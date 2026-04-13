"""
main.py
-------
CampusCare FastAPI backend — fully wired pipeline:
  1. De-identification (PHI scrubbing)
  2. RAG retrieval from ChromaDB
  3. Groq API text response generation (llama-3.3-70b-versatile)
  4. Groq vision image triage (meta-llama/llama-4-scout-17b-16e-instruct)
  5. Doctor visit question scripting

Run:
    uvicorn main:app --reload

Requirements:
    pip install fastapi uvicorn python-multipart groq python-dotenv chromadb sentence-transformers pypdf langchain langchain-community pillow spacy
    python -m spacy download en_core_web_sm
    Copy .env.example to .env and set GROQ_API_KEY
"""

import os
import re
import json
import base64
import logging
from io import BytesIO

import spacy
import asyncio
from groq import Groq
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from PIL import Image

load_dotenv()

from prompt import (
    SYSTEM_PROMPT,
    FULL_SYSTEM_PROMPT,
    EMERGENCY_TRIAGE_PROMPT,
    build_question_scripting_prompt,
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

TEXT_MODEL = "llama-3.3-70b-versatile"
VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct"

groq_client = Groq(api_key=os.environ.get("GROQ_API_KEY"))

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
# EMERGENCY PRE-FLIGHT CHECK
# Runs EMERGENCY_TRIAGE_PROMPT as a fast classifier before the main pipeline.
# Returns True only if the message clearly describes an immediate emergency.
# Defaults to False on any parse error or ambiguity.
# ─────────────────────────────────────────────

def check_emergency_intercept(user_text: str) -> bool:
    try:
        response = groq_client.chat.completions.create(
            model=TEXT_MODEL,
            messages=[
                {"role": "system", "content": EMERGENCY_TRIAGE_PROMPT},
                {"role": "user", "content": user_text},
            ],
            temperature=0.0,
            max_tokens=80,
        )
        raw = response.choices[0].message.content.strip()
        raw = re.sub(r"```(?:json)?", "", raw).strip().rstrip("`").strip()
        json_match = re.search(r'\{.*\}', raw, re.DOTALL)
        if json_match:
            raw = json_match.group(0)
        result = json.loads(raw)
        return bool(result.get("is_emergency", False))
    except Exception as e:
        logger.warning(f"Emergency pre-check failed (defaulting to False): {e}")
        return False


# ─────────────────────────────────────────────
# TRIAGE LEVEL PARSER
# Trusts the explicit "TRIAGE: Level X" prefix the system prompt requires.
# Only falls back to keyword scanning for Level 4 (emergencies), where a false
# negative is more dangerous than a false positive. Levels 1–3 default to
# GATHERING if the LLM omits the prefix — broad keyword matching on those levels
# caused too many false positives in GATHERING-phase responses.
# ─────────────────────────────────────────────

def parse_triage_level(bot_reply: str) -> tuple[int, str]:
    """
    Extracts the triage level from the bot's response.
    Returns (triage_level: int, status: str).
    triage_level=0 means the bot is still gathering info — no badge shown.
    """
    # Explicit prefix is the canonical signal
    prefix_match = re.search(r'TRIAGE:\s*Level\s*([1-4])', bot_reply, re.IGNORECASE)
    if prefix_match:
        level = int(prefix_match.group(1))
        status_map = {1: "ROUTINE", 2: "MENTAL_HEALTH", 3: "URGENT", 4: "EMERGENCY"}
        return level, status_map[level]

    # Level 4 only — false negatives on emergencies are more dangerous than
    # false positives. Levels 1–3 fall through to GATHERING rather than risk
    # a misclassification from common triage-adjacent phrases.
    lower = bot_reply.lower()
    if any(p in lower for p in ["call 911", "call emergency services",
                                  "go to the emergency room", "go to the er",
                                  "life-threatening"]):
        return 4, "EMERGENCY"

    # No explicit prefix and no clear emergency — still gathering
    return 0, "GATHERING"


# ─────────────────────────────────────────────
# QUESTION SCRIPTING
# ─────────────────────────────────────────────

def generate_question_script(conversation_history: list[dict], status: str = "URGENT") -> list[str]:
    try:
        messages = [{"role": "system", "content": build_question_scripting_prompt(status)}]
        messages.extend(conversation_history)
        messages.append({"role": "user", "content": "Please generate my question list now."})

        response = groq_client.chat.completions.create(
            model=TEXT_MODEL, messages=messages, max_tokens=300
        )
        raw = response.choices[0].message.content.strip()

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

        # 3. Run emergency pre-check and RAG retrieval concurrently to minimise latency
        loop = asyncio.get_event_loop()
        emergency_future = loop.run_in_executor(None, check_emergency_intercept, safe_input)
        rag_future = loop.run_in_executor(None, retrieve, safe_input)
        is_emergency, retrieved_chunks = await asyncio.gather(emergency_future, rag_future)

        if is_emergency:
            logger.info("Emergency pre-check triggered — short-circuiting to emergency response.")
            yield (json.dumps({
                "type": "complete",
                "data": {
                    "status": "EMERGENCY",
                    "triage_level": 4,
                    "show_emergency_modal": True,
                    "message": (
                        "This sounds like it could be a medical emergency. "
                        "Please call 911 or go to the nearest emergency room immediately. "
                        "If you're having thoughts of self-harm, call or text 988 right now."
                    ),
                    "question_script": None,
                }
            }) + "\n").encode("utf-8")
            return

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

        # 6. Stream Groq generation
        # Buffer the first line to detect and silently discard the TRIAGE: Level X
        # prefix before it reaches the client. Once resolved, stream normally.
        bot_reply = ""
        try:
            response = groq_client.chat.completions.create(
                model=TEXT_MODEL,
                messages=messages,
                temperature=0.3,
                max_tokens=350,
                stream=True,
            )

            prefix_resolved = False   # True once we've handled the first line
            stream_buffer = ""        # accumulates tokens until first newline

            for chunk in response:
                token = chunk.choices[0].delta.content or ""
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
                            yield (json.dumps({"type": "chunk", "content": stream_buffer}) + "\n").encode("utf-8")
                        elif remainder:
                            yield (json.dumps({"type": "chunk", "content": remainder}) + "\n").encode("utf-8")
                        stream_buffer = ""

            # Response ended without a newline — strip inline prefix if present
            if not prefix_resolved and stream_buffer:
                cleaned = re.sub(
                    r'^\s*TRIAGE:\s*Level\s*[1-4]\s*',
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

        # 8. Strip triage prefix for display — remove from anywhere in the string,
        #    not just the start, since the LLM occasionally places it mid/end.
        display_message = re.sub(
            r'\s*TRIAGE:\s*Level\s*[1-4]\s*\n?',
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

        # 11. Generate question script for all clinic-level triage
        question_script = None
        if triage_level in (2, 3):
            question_script = generate_question_script(request.conversation_history, status)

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
        response = groq_client.chat.completions.create(
            model=VISION_MODEL,
            messages=[{
                "role": "user",
                "content": [
                    {"type": "text", "text": vision_prompt},
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{image_b64}"}},
                ],
            }],
            temperature=0.1,
            max_tokens=500,
        )
        raw = response.choices[0].message.content.strip()
        raw = re.sub(r"```(?:json)?", "", raw).strip().rstrip("`").strip()
        json_match = re.search(r'\{.*\}', raw, re.DOTALL)
        if json_match:
            raw = json_match.group(0)
        vision_result = json.loads(raw)

    except json.JSONDecodeError:
        logger.warning("Vision model did not return valid JSON — escalating to Urgent Care")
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
        logger.error(f"Vision inference failed: {e}")
        raise HTTPException(status_code=503, detail="Vision model unavailable.")

    llava_triage = vision_result.get("triage_level", "URGENT_CARE")
    confidence = vision_result.get("confidence", "LOW")
    description = vision_result.get("visual_description", "")
    reasoning = vision_result.get("reasoning", "")

    if confidence == "LOW" and llava_triage == "SELF_CARE":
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