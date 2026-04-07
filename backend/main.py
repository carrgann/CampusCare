"""
main.py
-------
CampusCare FastAPI backend — fully wired pipeline:
  1. De-identification (PHI scrubbing)
  2. LLM-based emergency triage check
  3. RAG retrieval from ChromaDB
  4. Ollama (llama3.2) text response generation
  5. LLaVA image triage (when image is uploaded)
  6. Doctor visit question scripting

Run:
    uvicorn main:app --reload

Requirements:
    pip install fastapi uvicorn python-multipart ollama chromadb sentence-transformers pypdf langchain langchain-community pillow spacy
    python -m spacy download en_core_web_sm
    ollama pull llama3.2
    ollama pull llava
"""

import re
import json
import base64
import logging
from io import BytesIO

import ollama
import spacy
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from pydantic import BaseModel

from prompt import (
    SYSTEM_PROMPT,
    EMERGENCY_TRIAGE_PROMPT,
    QUESTION_SCRIPTING_PROMPT,
    build_llava_prompt,
    build_rag_prompt,
)
from ingest import get_retriever

# ─────────────────────────────────────────────
# SETUP
# ─────────────────────────────────────────────

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("campuscare")

app = FastAPI(title="CampusCare Triage Backend", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)

try:
    nlp = spacy.load("en_core_web_sm")
    logger.info("spaCy NER model loaded.")
except OSError:
    nlp = None
    logger.warning("spaCy model not found. Run: python -m spacy download en_core_web_sm")

try:
    retrieve = get_retriever(n_results=4)
    logger.info("ChromaDB retriever ready.")
except Exception as e:
    retrieve = lambda q: []
    logger.warning(f"ChromaDB not ready (run ingest.py first): {e}")

TEXT_MODEL = "gemma4:e2b"
VISION_MODEL = "llava"

# ─────────────────────────────────────────────
# REQUEST / RESPONSE MODELS
# ─────────────────────────────────────────────

class ChatRequest(BaseModel):
    user_input: str
    conversation_history: list[dict] = []
    session_context: str = ""


class TriageResponse(BaseModel):
    status: str
    message: str
    triage_level: int
    show_emergency_modal: bool
    question_script: list[str] | None = None


# ─────────────────────────────────────────────
# PHI SCRUBBING
# ─────────────────────────────────────────────

def rule_based_scrubber(text: str) -> str:
    patterns = {
        "phone":      r"\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b",
        "email":      r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b",
        "student_id": r"\b\d{8,9}\b",
        "ssn":        r"\b\d{3}-\d{2}-\d{4}\b",
        "dob":        r"\b(0?[1-9]|1[0-2])[/\-](0?[1-9]|[12]\d|3[01])[/\-](\d{2}|\d{4})\b",
    }
    for label, pattern in patterns.items():
        text = re.sub(pattern, f"[{label.upper()} REDACTED]", text, flags=re.IGNORECASE)
    return text


def ner_scrubber(text: str) -> str:
    if nlp is None:
        return text
    doc = nlp(text)
    scrubbed = text
    for ent in reversed(doc.ents):
        if ent.label_ in {"PERSON", "GPE", "LOC", "ORG", "FAC"}:
            scrubbed = scrubbed[:ent.start_char] + f"[{ent.label_} REDACTED]" + scrubbed[ent.end_char:]
    return scrubbed


def scrub_phi(text: str) -> str:
    return ner_scrubber(rule_based_scrubber(text))


# ─────────────────────────────────────────────
# EMERGENCY DETECTION
# NOTE: This is a regular def (sync), NOT async.
# Calling it with await was causing the 500 errors.
# ─────────────────────────────────────────────

def is_emergency(user_input: str) -> tuple[bool, str]:
    """
    Asks the LLM to classify whether the input describes an emergency.
    Returns (is_emergency: bool, reasoning: str).

    FIX: Defaults to FALSE on parse failure — the original defaulting to True
    was causing every message to be flagged as emergency when the LLM returned
    any non-JSON text. Mild symptoms now correctly fall through to triage.
    """
    try:
        response = ollama.chat(
            model=TEXT_MODEL,
            messages=[
                {"role": "system", "content": EMERGENCY_TRIAGE_PROMPT},
                {"role": "user", "content": user_input},
            ],
            options={"temperature": 0.0},
        )
        raw = response["message"]["content"].strip()

        # Strip markdown code fences — llama3.2 sometimes wraps JSON in ```
        raw = re.sub(r"```(?:json)?", "", raw).strip().rstrip("`").strip()

        # Sometimes the model adds a sentence before the JSON — find the JSON object
        json_match = re.search(r'\{.*\}', raw, re.DOTALL)
        if json_match:
            raw = json_match.group(0)

        result = json.loads(raw)
        return bool(result.get("is_emergency", False)), result.get("reasoning", "")

    except json.JSONDecodeError as e:
        # FIX: Log the raw output so you can see what the model actually returned
        logger.warning(f"Emergency check JSON parse failed: {e} | Raw output: {raw!r}")
        # FIX: Default to FALSE, not True — ambiguous responses are NOT emergencies.
        # The triage prompt will still handle escalation for genuine edge cases.
        return False, "Could not parse emergency check — passing to triage."

    except Exception as e:
        logger.error(f"Emergency check failed entirely: {e}")
        # Only hard-fail (return True) if Ollama itself is unreachable,
        # because that means the whole system is down.
        return True, "System error — defaulting to safe escalation."


# ─────────────────────────────────────────────
# TRIAGE LEVEL PARSER
# FIX: Now looks for the explicit "TRIAGE: Level X" prefix the system prompt
# requires, instead of scanning the full response body for loose keywords
# like "emergency" (which appears in the system prompt itself and causes
# false positives on every single response).
# ─────────────────────────────────────────────

def parse_triage_level(bot_reply: str) -> tuple[int, str]:
    """
    Extracts the triage level from the bot's response.
    Returns (triage_level: int, status: str).

    Expected format from LLM: first line = "TRIAGE: Level X"
    Falls back to keyword scanning if the prefix is missing.
    """
    # If the bot is still gathering info, return level 0 (no badge shown)
    if bot_reply.strip().upper().startswith("GATHERING:"):
        return 0, "GATHERING"
    # Primary: look for the structured prefix
    prefix_match = re.search(r'TRIAGE:\s*Level\s*([1-4])', bot_reply, re.IGNORECASE)
    if prefix_match:
        level = int(prefix_match.group(1))
        status_map = {1: "ROUTINE", 2: "MENTAL_HEALTH", 3: "URGENT", 4: "EMERGENCY"}
        return level, status_map[level]

    # Fallback: keyword scan (less reliable — only used if LLM ignores format instruction)
    lower = bot_reply.lower()

    # Check for level numbers explicitly mentioned
    if "level 4" in lower:
        return 4, "EMERGENCY"
    if "level 3" in lower:
        return 3, "URGENT"
    if "level 2" in lower:
        return 2, "MENTAL_HEALTH"
    if "level 1" in lower:
        return 1, "ROUTINE"

    # FIX: Only check for "urgent care" keyword, NOT bare "emergency" —
    # the word "emergency" appears in the system prompt and bot explanations
    # constantly, causing every response to be mis-classified as Level 4.
    if "urgent care" in lower and "not an emergency" not in lower:
        return 3, "URGENT"
    if "counseling" in lower or "caps" in lower or "mental health" in lower:
        return 2, "MENTAL_HEALTH"

    # Default to Level 1 for unclassified mild responses
    logger.warning(f"Could not parse triage level from response — defaulting to Level 1")
    return 1, "ROUTINE"


# ─────────────────────────────────────────────
# QUESTION SCRIPTING
# ─────────────────────────────────────────────

def generate_question_script(conversation_history: list[dict]) -> list[str]:
    try:
        messages = [{"role": "system", "content": QUESTION_SCRIPTING_PROMPT}]
        messages.extend(conversation_history)
        messages.append({"role": "user", "content": "Please generate my question list now."})

        response = ollama.chat(model=TEXT_MODEL, messages=messages)
        raw = response["message"]["content"].strip()

        lines = raw.split("\n")
        questions = [
            re.sub(r"^\d+[\.\)]\s*", "", line).strip()
            for line in lines
            if line.strip() and re.match(r"^\d+", line.strip())
        ]
        return questions if questions else [raw]

    except Exception as e:
        logger.error(f"Question scripting failed: {e}")
        return ["What are my treatment options?", "When should I follow up?"]


# ─────────────────────────────────────────────
# MAIN CHAT ENDPOINT
# ─────────────────────────────────────────────

@app.post("/api/chat", response_model=TriageResponse)
async def chat(request: ChatRequest):
    # 1. PHI scrubbing
    safe_input = scrub_phi(request.user_input)
    logger.info(f"Input after scrubbing: {safe_input[:100]}...")

    # 2. Emergency check — sync call (no await)
    emergency, reason = is_emergency(safe_input)
    if emergency:
        logger.warning(f"Emergency detected: {reason}")
        return TriageResponse(
            status="EMERGENCY",
            triage_level=4,
            show_emergency_modal=True,
            message=(
                "Based on what you have described, this may need immediate attention. "
                "Please use the Emergency button above to contact 911, Campus Police, "
                "or a crisis line right now. Do not wait."
            ),
        )

    # 3. RAG retrieval
    retrieved_chunks = retrieve(safe_input)
    if not retrieved_chunks:
        logger.warning("No RAG chunks retrieved — responding without grounding.")

    # 4. Build augmented prompt
    augmented_prompt = build_rag_prompt(
        user_query=safe_input,
        retrieved_chunks=retrieved_chunks,
        session_context=request.session_context,
    )

    # 5. Build message list — system prompt + history + augmented user message
    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    messages.extend(request.conversation_history)
    messages.append({"role": "user", "content": augmented_prompt})

    # 6. Ollama generation
    try:
        response = ollama.chat(
            model=TEXT_MODEL,
            messages=messages,
            options={"temperature": 0.3},
        )
        bot_reply = response["message"]["content"].strip()
        logger.info(f"Bot reply preview: {bot_reply[:150]}")
    except Exception as e:
        logger.error(f"Ollama generation failed: {e}")
        raise HTTPException(status_code=503, detail="AI model unavailable. Please try again.")

    # 7. Parse triage level from structured prefix
    triage_level, status = parse_triage_level(bot_reply)

    # Strip the "TRIAGE: Level X" prefix line from the message shown to the user
    # so the UI shows clean text (the badge already shows the level)
    display_message = re.sub(
        r'^(TRIAGE:\s*Level\s*[1-4]|GATHERING:)\s*\n?', 
        '', 
        bot_reply, 
        flags=re.IGNORECASE
    ).strip()
    # 8. Safety net — if triage level came back as 4 from the response text,
    # show the emergency modal even though the pre-check didn't catch it
    if triage_level == 4:
        return TriageResponse(
            status="EMERGENCY",
            triage_level=4,
            show_emergency_modal=True,
            message=display_message,
        )

    # 9. Question scripting for clinic-bound cases (after 2+ exchanges)
    question_script = None
    if triage_level in (2, 3) and len(request.conversation_history) >= 4:
        question_script = generate_question_script(request.conversation_history)

    # In the chat endpoint, change the triage_level return for GATHERING
    if status == "GATHERING":
        return TriageResponse(
            status="GATHERING",
            triage_level=0,
            show_emergency_modal=False,
            message=display_message,
        )

    return TriageResponse(
        status=status,
        triage_level=triage_level,
        show_emergency_modal=False,
        message=display_message,
        question_script=question_script,
    )


# ─────────────────────────────────────────────
# IMAGE TRIAGE ENDPOINT
# ─────────────────────────────────────────────

@app.post("/api/triage-image", response_model=TriageResponse)
async def triage_image(
    image: UploadFile = File(...),
    symptom_description: str = Form(default=""),
    session_context: str = Form(default=""),
):
    if image.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=400, detail="Unsupported image format. Use JPEG, PNG, or WebP.")

    image_bytes = await image.read()
    try:
        pil_img = Image.open(BytesIO(image_bytes)).convert("RGB")
        pil_img.thumbnail((1024, 1024))
        buffer = BytesIO()
        pil_img.save(buffer, format="JPEG", quality=85)
        image_b64 = base64.b64encode(buffer.getvalue()).decode("utf-8")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not process image: {e}")

    safe_description = scrub_phi(symptom_description) if symptom_description else ""

    if safe_description:
        emergency, reason = is_emergency(safe_description)
        if emergency:
            return TriageResponse(
                status="EMERGENCY",
                triage_level=4,
                show_emergency_modal=True,
                message="Based on your description, this may be an emergency. Please use the Emergency button above.",
            )

    vision_prompt = build_llava_prompt(safe_description, session_context)

    try:
        response = ollama.chat(
            model=VISION_MODEL,
            messages=[{"role": "user", "content": vision_prompt, "images": [image_b64]}],
            options={"temperature": 0.1},
        )
        raw = response["message"]["content"].strip()
        raw = re.sub(r"```(?:json)?", "", raw).strip().rstrip("`").strip()
        json_match = re.search(r'\{.*\}', raw, re.DOTALL)
        if json_match:
            raw = json_match.group(0)
        vision_result = json.loads(raw)

    except json.JSONDecodeError:
        logger.warning("LLaVA did not return valid JSON — escalating to Urgent Care")
        return TriageResponse(
            status="URGENT",
            triage_level=3,
            show_emergency_modal=False,
            message=(
                "I was not able to clearly analyze the image. To be safe, I would recommend "
                "having this looked at by a healthcare provider within the next 48-72 hours. "
                "Can you describe what you are seeing in words?"
            ),
        )
    except Exception as e:
        logger.error(f"LLaVA inference failed: {e}")
        raise HTTPException(status_code=503, detail="Vision model unavailable.")

    llava_triage = vision_result.get("triage_level", "URGENT_CARE")
    confidence = vision_result.get("confidence", "LOW")
    description = vision_result.get("visual_description", "")
    reasoning = vision_result.get("reasoning", "")

    if confidence in ("LOW", "MEDIUM") and llava_triage == "SELF_CARE":
        llava_triage = "URGENT_CARE"
        reasoning += " (escalated due to low visual confidence)"

    triage_map = {
        "SELF_CARE":   (1, "ROUTINE"),
        "URGENT_CARE": (3, "URGENT"),
        "EMERGENCY":   (4, "EMERGENCY"),
    }
    triage_level, status = triage_map.get(llava_triage, (3, "URGENT"))

    message_parts = []
    if description:
        message_parts.append(f"Looking at your image: {description}")
    if vision_result.get("skin_tone_note"):
        message_parts.append(f"Note: {vision_result['skin_tone_note']}")
    if reasoning:
        message_parts.append(reasoning)

    if triage_level == 1:
        message_parts.append("This looks manageable with self-care. Would you like some home remedy suggestions?")
    elif triage_level == 3:
        message_parts.append("I would recommend getting this looked at by a provider within 48-72 hours.")
    elif triage_level == 4:
        message_parts.append("This needs immediate attention. Please use the Emergency button above.")

    return TriageResponse(
        status=status,
        triage_level=triage_level,
        show_emergency_modal=(triage_level == 4),
        message=" ".join(message_parts),
    )


# ─────────────────────────────────────────────
# QUESTION SCRIPTING ENDPOINT
# ─────────────────────────────────────────────

@app.post("/api/question-script")
async def question_script(request: ChatRequest):
    questions = generate_question_script(request.conversation_history)
    return {"questions": questions}


# ─────────────────────────────────────────────
# HEALTH CHECK
# ─────────────────────────────────────────────

@app.get("/health")
async def health():
    return {"status": "ok", "models": {"text": TEXT_MODEL, "vision": VISION_MODEL}}