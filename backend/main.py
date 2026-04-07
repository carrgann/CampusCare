"""
main.py
-------
CampusCare FastAPI backend — fully wired pipeline:
  1. De-identification (PHI scrubbing)
  2. LLM-based emergency triage check  ← replaces brittle keyword list
  3. RAG retrieval from ChromaDB
  4. Ollama (llama3.2) text response generation
  5. LLaVA image triage (when image is uploaded)
  6. Doctor visit question scripting

Run:
    uvicorn main:app --reload

Requirements:
    pip install fastapi uvicorn python-multipart ollama chromadb \
                sentence-transformers pypdf langchain langchain-community \
                pillow spacy
    python -m spacy download en_core_web_sm   # for NER-based PHI scrubbing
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

# Allow requests from your Next.js frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Load spaCy NER model once at startup (for LLM-assisted PHI scrubbing)
try:
    nlp = spacy.load("en_core_web_sm")
    logger.info("spaCy NER model loaded.")
except OSError:
    nlp = None
    logger.warning("spaCy model not found. Run: python -m spacy download en_core_web_sm")

# Load ChromaDB retriever once at startup
try:
    retrieve = get_retriever(n_results=4)
    logger.info("ChromaDB retriever ready.")
except Exception as e:
    retrieve = lambda q: []
    logger.warning(f"ChromaDB not ready (run ingest.py first): {e}")

# Ollama model names
TEXT_MODEL = "llama3.2"
VISION_MODEL = "llava"

# ─────────────────────────────────────────────
# REQUEST / RESPONSE MODELS
# ─────────────────────────────────────────────

class ChatRequest(BaseModel):
    user_input: str
    conversation_history: list[dict] = []   # list of {role, content} dicts
    session_context: str = ""               # ephemeral health info, never persisted


class TriageResponse(BaseModel):
    status: str                             # ROUTINE | MENTAL_HEALTH | URGENT | EMERGENCY
    message: str
    triage_level: int                       # 1–4
    show_emergency_modal: bool
    question_script: list[str] | None = None


# ─────────────────────────────────────────────
# PHI SCRUBBING — DE-IDENTIFICATION LAYER
# ─────────────────────────────────────────────

def rule_based_scrubber(text: str) -> str:
    """
    Layer 1: Regex patterns remove obvious PHI.
    Catches phone numbers, emails, student IDs, dates of birth, SSNs.
    """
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
    """
    Layer 2: spaCy NER removes named entities — catches names, locations,
    and organizations that regex misses (e.g., "I go to the clinic on Maple Street").
    """
    if nlp is None:
        return text

    doc = nlp(text)
    scrubbed = text
    # Work backwards through entities so character positions stay valid
    for ent in reversed(doc.ents):
        if ent.label_ in {"PERSON", "GPE", "LOC", "ORG", "FAC"}:
            scrubbed = scrubbed[:ent.start_char] + f"[{ent.label_} REDACTED]" + scrubbed[ent.end_char:]
    return scrubbed


def scrub_phi(text: str) -> str:
    """Full de-identification pipeline: regex → NER."""
    text = rule_based_scrubber(text)
    text = ner_scrubber(text)
    return text


# ─────────────────────────────────────────────
# EMERGENCY DETECTION — LLM-BASED
# Replaces fragile keyword list with semantic understanding
# ─────────────────────────────────────────────

def is_emergency(user_input: str) -> tuple[bool, str]:
    """
    Asks the LLM to classify whether the input describes an emergency.
    Returns (is_emergency: bool, reasoning: str).
    Falls back to True (safe escalation) on any parsing failure.
    """
    try:
        response = ollama.chat(
            model=TEXT_MODEL,
            messages=[
                {"role": "system", "content": EMERGENCY_TRIAGE_PROMPT},
                {"role": "user", "content": user_input},
            ],
            options={"temperature": 0.0},  # deterministic for safety checks
        )
        raw = response["message"]["content"].strip()

        # Strip markdown code fences if the model wraps the JSON
        raw = re.sub(r"```json|```", "", raw).strip()
        result = json.loads(raw)

        return bool(result.get("is_emergency", True)), result.get("reasoning", "")

    except Exception as e:
        logger.error(f"Emergency check failed: {e} — defaulting to escalate")
        return True, "Safety check failed; defaulting to emergency escalation."


# ─────────────────────────────────────────────
# QUESTION SCRIPTING
# ─────────────────────────────────────────────

def generate_question_script(conversation_history: list[dict]) -> list[str]:
    """
    Generates a list of doctor-visit questions based on the conversation so far.
    """
    try:
        messages = [{"role": "system", "content": QUESTION_SCRIPTING_PROMPT}]
        messages.extend(conversation_history)
        messages.append({"role": "user", "content": "Please generate my question list now."})

        response = ollama.chat(model=TEXT_MODEL, messages=messages)
        raw = response["message"]["content"].strip()

        # Parse numbered list into clean array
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
    """
    Full triage pipeline for text-based symptom input.
    """
    # 1. Scrub PHI before anything touches persistent systems
    safe_input = scrub_phi(request.user_input)
    logger.info(f"Input after scrubbing: {safe_input[:100]}...")

    # 2. LLM-based emergency check (semantic, not keyword-based)
    emergency, reason = is_emergency(safe_input)
    if emergency:
        logger.warning(f"Emergency detected: {reason}")
        return TriageResponse(
            status="EMERGENCY",
            triage_level=4,
            show_emergency_modal=True,
            message=(
                "⚠️ Based on what you've described, this may need immediate attention. "
                "Please use the Emergency button above to contact 911, Campus Police, "
                "or a crisis line right now. Don't wait."
            ),
        )

    # 3. RAG retrieval — fetch relevant health knowledge chunks
    retrieved_chunks = retrieve(safe_input)
    if not retrieved_chunks:
        logger.warning("No RAG chunks retrieved — responding without grounding.")

    # 4. Build the augmented prompt
    augmented_prompt = build_rag_prompt(
        user_query=safe_input,
        retrieved_chunks=retrieved_chunks,
        session_context=request.session_context,  # ephemeral, never stored
    )

    # 5. Build conversation history for multi-turn context
    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    messages.extend(request.conversation_history)
    messages.append({"role": "user", "content": augmented_prompt})

    # 6. Generate response via local Ollama llama3.2
    try:
        response = ollama.chat(
            model=TEXT_MODEL,
            messages=messages,
            options={"temperature": 0.3},  # low temp for consistent medical guidance
        )
        bot_reply = response["message"]["content"].strip()
    except Exception as e:
        logger.error(f"Ollama generation failed: {e}")
        raise HTTPException(status_code=503, detail="AI model unavailable. Please try again.")

    # 7. Determine triage level from bot reply for frontend routing
    #    (The LLM is instructed to include the level in its response; we parse it)
    triage_level = 1
    status = "ROUTINE"
    if "level 4" in bot_reply.lower() or "emergency" in bot_reply.lower():
        triage_level = 4
        status = "EMERGENCY"
    elif "level 3" in bot_reply.lower() or "urgent care" in bot_reply.lower():
        triage_level = 3
        status = "URGENT"
    elif "level 2" in bot_reply.lower() or "counseling" in bot_reply.lower() or "mental health" in bot_reply.lower():
        triage_level = 2
        status = "MENTAL_HEALTH"

    # 8. Offer question scripting for clinic-bound cases
    question_script = None
    if triage_level in (2, 3):
        # Only generate if the student has had at least 2 exchanges
        if len(request.conversation_history) >= 4:
            question_script = generate_question_script(request.conversation_history)

    return TriageResponse(
        status=status,
        triage_level=triage_level,
        show_emergency_modal=(triage_level == 4),
        message=bot_reply,
        question_script=question_script,
    )


# ─────────────────────────────────────────────
# IMAGE TRIAGE ENDPOINT
# Accepts image upload + optional symptom text, runs LLaVA
# ─────────────────────────────────────────────

@app.post("/api/triage-image", response_model=TriageResponse)
async def triage_image(
    image: UploadFile = File(...),
    symptom_description: str = Form(default=""),
):
    """
    Accepts a student-uploaded photo and optional text description.
    Runs LLaVA with Fitzpatrick-aware prompting.
    Low/medium confidence results are automatically escalated to Urgent Care.
    """
    # Validate file type
    if image.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=400, detail="Unsupported image format. Use JPEG, PNG, or WebP.")

    # Read and convert image to base64 for Ollama
    image_bytes = await image.read()
    try:
        # Resize large images to reduce inference time (LLaVA handles 336x336 internally)
        pil_img = Image.open(BytesIO(image_bytes)).convert("RGB")
        pil_img.thumbnail((1024, 1024))
        buffer = BytesIO()
        pil_img.save(buffer, format="JPEG", quality=85)
        image_b64 = base64.b64encode(buffer.getvalue()).decode("utf-8")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not process image: {e}")

    # Scrub any PHI in the text description
    safe_description = scrub_phi(symptom_description) if symptom_description else ""

    # Also run emergency check on the text description
    if safe_description:
        emergency, reason = is_emergency(safe_description)
        if emergency:
            return TriageResponse(
                status="EMERGENCY",
                triage_level=4,
                show_emergency_modal=True,
                message="⚠️ Based on your description, this may be an emergency. Please use the Emergency button above.",
            )

    # Build Fitzpatrick-aware LLaVA prompt
    vision_prompt = build_llava_prompt(safe_description)

    # Run LLaVA via Ollama
    try:
        response = ollama.chat(
            model=VISION_MODEL,
            messages=[
                {
                    "role": "user",
                    "content": vision_prompt,
                    "images": [image_b64],
                }
            ],
            options={"temperature": 0.1},  # low temp for clinical consistency
        )
        raw = response["message"]["content"].strip()
        raw = re.sub(r"```json|```", "", raw).strip()
        vision_result = json.loads(raw)

    except json.JSONDecodeError:
        # LLaVA didn't return valid JSON — safe fallback: escalate to Urgent Care
        logger.warning("LLaVA did not return valid JSON — escalating to Urgent Care")
        return TriageResponse(
            status="URGENT",
            triage_level=3,
            show_emergency_modal=False,
            message=(
                "I wasn't able to clearly analyze the image. To be safe, I'd recommend "
                "having this looked at by a healthcare provider within the next 48–72 hours. "
                "Can you describe what you're seeing in words?"
            ),
        )
    except Exception as e:
        logger.error(f"LLaVA inference failed: {e}")
        raise HTTPException(status_code=503, detail="Vision model unavailable.")

    # Map LLaVA triage level to response
    llava_triage = vision_result.get("triage_level", "URGENT_CARE")
    confidence = vision_result.get("confidence", "LOW")
    description = vision_result.get("visual_description", "")
    reasoning = vision_result.get("reasoning", "")

    # Confidence escalation rule: LOW/MEDIUM → never self-care
    if confidence in ("LOW", "MEDIUM") and llava_triage == "SELF_CARE":
        llava_triage = "URGENT_CARE"
        reasoning += " (escalated due to low visual confidence)"

    triage_map = {
        "SELF_CARE":   (1, "ROUTINE"),
        "URGENT_CARE": (3, "URGENT"),
        "EMERGENCY":   (4, "EMERGENCY"),
    }
    triage_level, status = triage_map.get(llava_triage, (3, "URGENT"))

    # Build a human-readable message combining visual analysis with guidance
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
        message_parts.append("I'd recommend getting this looked at by a provider within 48–72 hours.")
    elif triage_level == 4:
        message_parts.append("This needs immediate attention. Please use the Emergency button above.")

    return TriageResponse(
        status=status,
        triage_level=triage_level,
        show_emergency_modal=(triage_level == 4),
        message=" ".join(message_parts),
    )


# ─────────────────────────────────────────────
# QUESTION SCRIPTING ENDPOINT (standalone)
# Call this when user explicitly asks "help me prepare for my appointment"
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