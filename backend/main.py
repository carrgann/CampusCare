"""
main.py
-------
CampusCare FastAPI backend — fully wired pipeline:
  1. De-identification (PHI scrubbing)
  2. LLM-based emergency triage check
  3. RAG retrieval from ChromaDB
  4. Ollama (gemma4:e2b) text response generation
  5. LLaVA image triage (when image is uploaded)
  6. Doctor visit question scripting

v2 changes:
  - ChatRequest now accepts a structured HealthProfile instead of a flat
    session_context string.
  - serialize_profile_for_prompt() converts the profile vault data into a
    lean, prompt-injectable string.
  - FULL_SYSTEM_PROMPT (SYSTEM_PROMPT + CLINICAL_REASONING_ENGINE) is used
    for all text turns so the LLM reasons from raw lifestyle data correctly.

Run:
    uvicorn main:app --reload

Requirements:
    pip install fastapi uvicorn python-multipart ollama chromadb sentence-transformers pypdf langchain langchain-community pillow spacy
    python -m spacy download en_core_web_sm
    ollama pull gemma4:e2b
    ollama pull llava
"""

import re
import json
import base64
import logging
from io import BytesIO

import ollama
import spacy
import asyncio
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from PIL import Image

from prompt import (
    SYSTEM_PROMPT,
    FULL_SYSTEM_PROMPT,
    QUESTION_SCRIPTING_PROMPT,
    build_llava_prompt,
    build_rag_prompt,
)
from schemas import ChatRequest, TriageResponse, HealthProfile, serialize_profile_for_prompt
from ingest import get_retriever

# ─────────────────────────────────────────────
# SETUP
# ─────────────────────────────────────────────

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("campuscare")

app = FastAPI(title="CampusCare Triage Backend", version="2.0.0")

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
    retrieve = get_retriever(n_results=2)
    logger.info("ChromaDB retriever ready.")
except Exception as e:
    retrieve = lambda q: []
    logger.warning(f"ChromaDB not ready (run ingest.py first): {e}")

TEXT_MODEL = "llama3.2"
VISION_MODEL = "llava"


@app.on_event("startup")
async def warmup_model():
    """Load the text model into RAM at startup so the first user request is fast."""
    try:
        loop = asyncio.get_event_loop()
        await loop.run_in_executor(
            None,
            lambda: ollama.chat(
                model=TEXT_MODEL,
                messages=[{"role": "user", "content": "hi"}],
                options={"num_predict": 1},
            ),
        )
        logger.info(f"Model {TEXT_MODEL} warmed up and ready.")
    except Exception as e:
        logger.warning(f"Model warmup failed (will load on first request): {e}")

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
# TRIAGE LEVEL PARSER
# Looks for the explicit "TRIAGE: Level X" prefix the system prompt requires.
# Falls back to keyword scanning only if the LLM ignores the format instruction.
# ─────────────────────────────────────────────

def parse_triage_level(bot_reply: str) -> tuple[int, str]:
    """
    Extracts the triage level from the bot's response.
    Returns (triage_level: int, status: str).
    triage_level=0 means the bot is still gathering info — no badge shown.
    """
    # Explicit prefix is the most reliable signal
    prefix_match = re.search(r'TRIAGE:\s*Level\s*([1-4])', bot_reply, re.IGNORECASE)
    if prefix_match:
        level = int(prefix_match.group(1))
        status_map = {1: "ROUTINE", 2: "MENTAL_HEALTH", 3: "URGENT", 4: "EMERGENCY"}
        return level, status_map[level]

    # Keyword scan — catches responses where the LLM omits the prefix
    lower = bot_reply.lower()

    # Level 4
    if any(p in lower for p in ["level 4", "call 911", "emergency room", "go to the er",
                                  "go to the nearest", "life-threatening"]):
        return 4, "EMERGENCY"

    # Level 3
    if any(p in lower for p in ["level 3", "urgent care", "24-48 hours", "24 to 48",
                                  "within 24", "within 48", "provider within",
                                  "seen by a provider", "need to be seen",
                                  "seek professional", "seek medical",
                                  "warrants prompt", "see a doctor", "see a provider"]):
        if "not an emergency" not in lower:
            return 3, "URGENT"

    # Level 2
    if any(p in lower for p in ["level 2", "counseling", "caps", "mental health",
                                  "therapy", "therapist"]):
        return 2, "MENTAL_HEALTH"

    # Level 1
    if any(p in lower for p in ["level 1", "self-care", "home remedy",
                                  "manageable at home", "over-the-counter", "rest and"]):
        return 1, "ROUTINE"

    # No clear triage signal — treat as still gathering, no badge
    return 0, "GATHERING"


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
# MAIN CHAT ENDPOINT (STREAMING)
# ─────────────────────────────────────────────

async def chat_stream_generator(request: ChatRequest):
    """Generator that yields streaming chat response as newline-delimited JSON."""
    try:
        # 1. PHI scrubbing
        safe_input = scrub_phi(request.user_input)
        logger.info(f"Input after scrubbing: {safe_input[:100]}...")

        # 2. Serialize health profile to prompt-injectable string
        session_context = ""
        if request.health_profile:
            session_context = serialize_profile_for_prompt(request.health_profile)
            logger.info(f"Health profile context: {session_context[:120]}...")

        # 3. Run RAG retrieval concurrently
        loop = asyncio.get_event_loop()
        rag_future = loop.run_in_executor(None, retrieve, safe_input)
        retrieved_chunks = await rag_future
        if not retrieved_chunks:
            logger.warning("No RAG chunks retrieved — responding without grounding.")

        # 4. Build augmented prompt with RAG results and health profile
        augmented_prompt = build_rag_prompt(
            user_query=safe_input,
            retrieved_chunks=retrieved_chunks,
            session_context=session_context,
        )

        # 5. Build message list — only include clinical reasoning engine when a
        #    health profile is present (saves ~300 tokens on every anonymous turn)
        system_prompt = FULL_SYSTEM_PROMPT if request.health_profile else SYSTEM_PROMPT
        messages = [{"role": "system", "content": system_prompt}]
        messages.extend(request.conversation_history)
        messages.append({"role": "user", "content": augmented_prompt})

        # 6. Stream Ollama generation
        # Buffer the first line to detect and silently discard the GATHERING:/TRIAGE:
        # prefix before it reaches the client. Once the prefix line is resolved,
        # stream remaining tokens normally.
        bot_reply = ""
        try:
            response = ollama.chat(
                model=TEXT_MODEL,
                messages=messages,
                options={"temperature": 0.3, "num_predict": 350},
                stream=True,
            )

            prefix_resolved = False   # True once we've handled the first line
            stream_buffer = ""        # accumulates tokens until first newline

            for chunk in response:
                token = chunk.get("message", {}).get("content", "")
                if not token:
                    continue
                bot_reply += token

                if prefix_resolved:
                    yield (json.dumps({"type": "chunk", "content": token}) + "\n").encode("utf-8")
                else:
                    stream_buffer += token
                    newline_pos = stream_buffer.find('\n')
                    if newline_pos != -1:
                        first_line = stream_buffer[:newline_pos]
                        is_prefix = bool(re.match(
                            r'^\s*TRIAGE:\s*Level\s*[1-4]\s*$',
                            first_line, re.IGNORECASE
                        ))
                        prefix_resolved = True
                        remainder = stream_buffer[newline_pos + 1:]
                        if not is_prefix:
                            # No recognised prefix — send everything buffered so far
                            yield (json.dumps({"type": "chunk", "content": stream_buffer}) + "\n").encode("utf-8")
                        elif remainder:
                            # Prefix discarded; stream only what followed it
                            yield (json.dumps({"type": "chunk", "content": remainder}) + "\n").encode("utf-8")
                        stream_buffer = ""

            # Response ended without ever finding a newline (prefix and message on
            # the same line, e.g. "GATHERING: How long have you had this?")
            if not prefix_resolved and stream_buffer:
                cleaned = re.sub(
                    r'^\s*(GATHERING:|TRIAGE:\s*Level\s*[1-4])\s*',
                    '', stream_buffer, flags=re.IGNORECASE
                )
                if cleaned:
                    yield (json.dumps({"type": "chunk", "content": cleaned}) + "\n").encode("utf-8")

        except Exception as e:
            logger.error(f"Ollama generation failed: {e}")
            yield (json.dumps({"type": "error", "message": "AI model unavailable. Please try again."}) + "\n").encode("utf-8")
            return

        logger.info(f"Bot reply preview: {bot_reply[:150]}")

        # 7. Parse triage level
        triage_level, status = parse_triage_level(bot_reply)

        # 8. Strip triage prefix for display
        display_message = re.sub(
            r'^TRIAGE:\s*Level\s*[1-4]\s*\n?',
            '',
            bot_reply,
            flags=re.IGNORECASE
        ).strip()

        # 9. Handle emergency escalation
        if triage_level == 4:
            yield (json.dumps({
                "type": "complete",
                "data": {
                    "status": "EMERGENCY",
                    "triage_level": 4,
                    "show_emergency_modal": True,
                    "message": display_message,
                    "question_script": None,
                }
            }) + "\n").encode("utf-8")
            return

        # 10. Handle gathering state
        if status == "GATHERING":
            yield (json.dumps({
                "type": "complete",
                "data": {
                    "status": "GATHERING",
                    "triage_level": 0,
                    "show_emergency_modal": False,
                    "message": display_message,
                    "question_script": None,
                }
            }) + "\n").encode("utf-8")
            return

        # 11. Generate question script if enough conversation depth
        question_script = None
        if triage_level in (2, 3) and len(request.conversation_history) >= 4:
            question_script = generate_question_script(request.conversation_history)

        # 12. Return final response
        yield (json.dumps({
            "type": "complete",
            "data": {
                "status": status,
                "triage_level": triage_level,
                "show_emergency_modal": False,
                "message": display_message,
                "question_script": question_script,
            }
        }) + "\n").encode("utf-8")

    except Exception as e:
        logger.error(f"Stream error: {e}")
        yield (json.dumps({"type": "error", "message": f"Unexpected error: {str(e)}"}) + "\n").encode("utf-8")


@app.post("/api/chat")
async def chat(request: ChatRequest):
    """Stream the chat response as newline-delimited JSON."""
    return StreamingResponse(
        chat_stream_generator(request),
        media_type="application/x-ndjson",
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