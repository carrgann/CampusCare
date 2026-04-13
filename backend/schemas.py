"""
schemas.py
----------
Pydantic models for CampusCare's structured health profile system.

v2.1 changes:
- Vitals: added sex_custom field (used when sex == "other")
- ClinicalHistory: conditions, allergies, vaccines are now lists (chip selections)
  rather than free-text strings. current_medications stays free-text.
- FamilyHistory: added custom: list[str] for user-added entries.
- serialize_profile_for_prompt() updated to merge preset + custom lists.
"""

from pydantic import BaseModel, Field
from typing import Literal, Optional


# ─────────────────────────────────────────────
# HEALTH PROFILE VAULTS
# ─────────────────────────────────────────────

class Vitals(BaseModel):
    age: Optional[int] = Field(None, ge=14, le=35)
    sex: Optional[Literal["male", "female", "other"]] = None
    sex_custom: Optional[str] = None          # populated when sex == "other"
    height_in: Optional[float] = Field(None, ge=48, le=96)
    weight_lbs: Optional[float] = Field(None, ge=80, le=500)


class CampusLoad(BaseModel):
    credit_hours: Optional[int] = Field(None, ge=0, le=24)
    stem_credit_hours: Optional[int] = Field(None, ge=0, le=24)
    work_hours_per_week: Optional[int] = Field(None, ge=0, le=80)
    extracurricular_hours_per_week: Optional[int] = Field(None, ge=0, le=40)
    living_situation: Optional[Literal[
        "dorm", "greek_house", "off_campus", "with_family"
    ]] = None


class ClinicalHistory(BaseModel):
    # Chip selections from preset list
    chronic_conditions: list[str] = []
    custom_conditions: list[str] = []        # user-typed additions

    # Free-text; label on frontend prompts for dosage
    current_medications: str = ""

    # Chip selections from preset list
    allergies: list[str] = []
    custom_allergies: list[str] = []         # user-typed additions

    recent_vaccines: list[str] = []
    custom_vaccines: list[str] = []          # user-typed additions
    vaccine_dates: dict[str, str] = {}       # vaccine name → date received (e.g. "Oct 2024")


class FamilyHistory(BaseModel):
    # Preset toggles
    heart_disease: bool = False
    diabetes: bool = False
    hypertension: bool = False
    stroke: bool = False
    cancer: bool = False
    mental_illness: bool = False
    autoimmune: bool = False
    asthma_or_allergies: bool = False

    # User-added free entries
    custom: list[str] = []


class SubstanceUse(BaseModel):
    alcohol_frequency: Optional[Literal["never", "rarely", "monthly", "weekly", "daily"]] = None
    alcohol_amount: Optional[str] = None
    alcohol_last_use: Optional[str] = None
    marijuana_frequency: Optional[Literal["never", "rarely", "monthly", "weekly", "daily"]] = None
    marijuana_last_use: Optional[str] = None
    tobacco_frequency: Optional[Literal["never", "rarely", "monthly", "weekly", "daily"]] = None
    tobacco_last_use: Optional[str] = None
    other_substances: list[str] = []
    custom_substances: list[str] = []


class SexualHealth(BaseModel):
    sexually_active: Optional[Literal["yes", "no", "prefer_not_to_say"]] = None
    last_sti_test: Optional[str] = None
    contraception: list[str] = []
    custom_contraception: list[str] = []
    sti_history: list[str] = []
    custom_sti_history: list[str] = []
    sexuality: list[str] = []
    sexuality_custom: Optional[str] = None   # filled when 'Other / not listed' is selected
    on_prep: Optional[bool] = None


class HealthProfile(BaseModel):
    vitals: Vitals = Field(default_factory=Vitals)
    campus_load: CampusLoad = Field(default_factory=CampusLoad)
    clinical_history: ClinicalHistory = Field(default_factory=ClinicalHistory)
    family_history: FamilyHistory = Field(default_factory=FamilyHistory)
    substance_use: SubstanceUse = Field(default_factory=SubstanceUse)
    sexual_health: SexualHealth = Field(default_factory=SexualHealth)


# ─────────────────────────────────────────────
# REQUEST / RESPONSE MODELS
# ─────────────────────────────────────────────

class ChatRequest(BaseModel):
    user_input: str
    conversation_history: list[dict] = []
    health_profile: Optional[HealthProfile] = None


class TriageResponse(BaseModel):
    status: str
    message: str
    triage_level: int
    show_emergency_modal: bool
    question_script: list[str] | None = None


# ─────────────────────────────────────────────
# PROFILE SERIALIZER
# Converts the structured profile into a terse, prompt-injectable string.
# Merges preset chip selections with user-added custom entries.
# Mirrors serializeProfileForPrompt() in HealthProfile.tsx — keep in sync.
# ─────────────────────────────────────────────

def serialize_profile_for_prompt(profile: HealthProfile) -> str:
    parts: list[str] = []

    # Vitals
    v = profile.vitals
    if v.age:
        parts.append(f"Age: {v.age}")
    if v.sex:
        # Use the custom free-text value if provided, otherwise use the enum value
        sex_label = v.sex_custom.strip() if v.sex == "other" and v.sex_custom else v.sex
        parts.append(f"Sex: {sex_label}")
    if v.height_in and v.weight_lbs:
        bmi = round(703 * v.weight_lbs / (v.height_in ** 2), 1)
        parts.append(f"BMI: {bmi}")

    # Campus load — raw numbers; LLM infers stress
    c = profile.campus_load
    if c.credit_hours is not None:
        parts.append(f"Credits: {c.credit_hours}")
    if c.stem_credit_hours is not None:
        parts.append(f"STEM credits: {c.stem_credit_hours}")
    if c.work_hours_per_week is not None:
        parts.append(f"Work hrs/wk: {c.work_hours_per_week}")
    if c.extracurricular_hours_per_week is not None:
        parts.append(f"Extracurricular hrs/wk: {c.extracurricular_hours_per_week}")
    if c.living_situation:
        parts.append(f"Living: {c.living_situation}")

    # Clinical history — merge preset + custom for each category
    h = profile.clinical_history
    all_conditions = [x for x in (h.chronic_conditions + h.custom_conditions) if x]
    if all_conditions:
        parts.append(f"Conditions: {', '.join(all_conditions)}")

    if h.current_medications.strip():
        parts.append(f"Meds: {h.current_medications.strip()}")

    all_allergies = [x for x in (h.allergies + h.custom_allergies) if x]
    if all_allergies:
        parts.append(f"Allergies: {', '.join(all_allergies)}")

    all_vaccines = [x for x in (h.recent_vaccines + h.custom_vaccines) if x]
    if all_vaccines:
        vaccine_parts = []
        for v in all_vaccines:
            date = h.vaccine_dates.get(v)
            vaccine_parts.append(f"{v} ({date})" if date else v)
        parts.append(f"Vaccines: {', '.join(vaccine_parts)}")

    # Family history — preset boolean flags + custom free entries
    fam_preset = [
        k.replace("_", " ")
        for k in ("heart_disease", "diabetes", "hypertension", "stroke",
                  "cancer", "mental_illness", "autoimmune", "asthma_or_allergies")
        if getattr(profile.family_history, k, False)
    ]
    all_fam = [x for x in (fam_preset + profile.family_history.custom) if x]
    if all_fam:
        parts.append(f"Family Hx: {', '.join(all_fam)}")

    # Substance use
    s = profile.substance_use
    if s:
        sub_parts: list[str] = []
        if s.alcohol_frequency == "never":
            sub_parts.append("Alcohol: never")
        elif s.alcohol_frequency:
            alc = f"Alcohol: {s.alcohol_frequency}"
            if s.alcohol_amount:
                alc += f" ({s.alcohol_amount}/occasion)"
            if s.alcohol_last_use:
                alc += f", last: {s.alcohol_last_use}"
            sub_parts.append(alc)
        if s.marijuana_frequency == "never":
            sub_parts.append("Marijuana: never")
        elif s.marijuana_frequency:
            mj = f"Marijuana: {s.marijuana_frequency}"
            if s.marijuana_last_use:
                mj += f", last: {s.marijuana_last_use}"
            sub_parts.append(mj)
        if s.tobacco_frequency == "never":
            sub_parts.append("Tobacco/vaping: never")
        elif s.tobacco_frequency:
            tb = f"Tobacco/vaping: {s.tobacco_frequency}"
            if s.tobacco_last_use:
                tb += f", last: {s.tobacco_last_use}"
            sub_parts.append(tb)
        all_other_sub = [x for x in (s.other_substances + s.custom_substances) if x]
        if all_other_sub:
            sub_parts.append(f"Other: {', '.join(all_other_sub)}")
        if sub_parts:
            parts.append(f"Substance use — {'; '.join(sub_parts)}")

    # Sexual health
    sh = profile.sexual_health
    if sh:
        sx_parts: list[str] = []
        if sh.sexually_active == "yes":
            sx_parts.append("Sexually active")
        elif sh.sexually_active == "no":
            sx_parts.append("Not sexually active")
        if sh.last_sti_test:
            sx_parts.append(f"Last STI test: {sh.last_sti_test}")
        all_contraception = [x for x in (sh.contraception + sh.custom_contraception) if x]
        if all_contraception:
            sx_parts.append(f"Contraception: {', '.join(all_contraception)}")
        all_sti_hx = [x for x in (sh.sti_history + sh.custom_sti_history) if x]
        if all_sti_hx:
            sx_parts.append(f"STI history: {', '.join(all_sti_hx)}")
        sexuality_display = [
            (sh.sexuality_custom if (entry == "Other / not listed" and sh.sexuality_custom) else entry)
            for entry in sh.sexuality
            if entry
        ]
        if sexuality_display:
            sx_parts.append(f"Sexuality: {', '.join(sexuality_display)}")
        if sh.on_prep:
            sx_parts.append("On PrEP")
        if sx_parts:
            parts.append(f"Sexual health — {'; '.join(sx_parts)}")

    return " | ".join(parts) if parts else ""