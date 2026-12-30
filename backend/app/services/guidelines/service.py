"""Guideline search with page-level citations.

Deliberately isolated: this package never imports the ECG, screening or referral
services and never reads patient tables. Retrieval is BM25 over verified
documents. It quotes passages; it does not write answers.
"""
import io
import math
import re
from abc import ABC, abstractmethod
from collections import Counter

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import Invalid
from app.models import GuidelineDocument, GuidelinePassage

STOP = set("a an and are as at be by can do does for from how i in is it many may me much of on or should that the their this "
           "to was what when where which who why will with you your we our us about after before if then than tell explain mean means meaning".split())
IDENTIFIER = re.compile(r"\b(?:HP|PT|RF)-\d{3,}\b|(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)|\b\d{4}\s?\d{4}\s?\d{4}\b|\S+@\S+\.\S+", re.I)
NOT_FOUND = "The information could not be found in the verified documents available to this assistant."


def tokens(text: str) -> list[str]:
    out = []
    for word in re.findall(r"[a-z0-9]+", text.lower()):
        if word in STOP:
            continue
        for suffix in ("ing", "ies", "es", "s"):
            if word.endswith(suffix) and len(word) - len(suffix) >= 4:
                word = word[: -len(suffix)] + ("y" if suffix == "ies" else "")
                break
        out.append(word.rstrip("e") if len(word) > 4 else word)
    return out


class Retriever(ABC):
    """Swap this for a vector or LLM-backed retriever later. Citations stay mandatory."""

    @abstractmethod
    def search(self, passages: list[GuidelinePassage], query: str, limit: int) -> list[tuple[GuidelinePassage, float]]: ...


class Bm25Retriever(Retriever):
    minimum_coverage = 0.6

    def search(self, passages, query, limit):
        terms = set(tokens(query))
        if not terms or not passages:
            return []
        docs = [Counter(tokens(f"{p.heading or ''} {p.heading or ''} {p.text}")) for p in passages]
        lengths = [sum(d.values()) for d in docs]
        average = sum(lengths) / len(lengths)
        frequency = {t: sum(t in d for d in docs) for t in terms}
        scored = []
        for passage, doc, length in zip(passages, docs, lengths):
            matched = [t for t in terms if doc[t]]
            if len(matched) / len(terms) < self.minimum_coverage:
                continue  # weak matches are reported as "not found", not stretched into an answer
            score = sum(
                math.log(1 + (len(docs) - frequency[t] + 0.5) / (frequency[t] + 0.5))
                * doc[t] * 2.5 / (doc[t] + 1.5 * (0.25 + 0.75 * length / average))
                for t in matched
            )
            scored.append((passage, score))
        return sorted(scored, key=lambda x: -x[1])[:limit]


retriever: Retriever = Bm25Retriever()


def search(db: Session, query: str, limit: int = 4) -> dict:
    if IDENTIFIER.search(query):
        raise Invalid("Remove patient identifiers (names, phone numbers, record numbers) from your question.",
                      code="patient_identifier_in_query")
    passages = list(db.scalars(select(GuidelinePassage).join(GuidelineDocument).where(GuidelineDocument.is_verified.is_(True))))
    hits = retriever.search(passages, query, limit)
    return {
        "found": bool(hits),
        "message": None if hits else NOT_FOUND,
        "passages": [
            {"document_id": p.document_id, "document": p.document.title, "publisher": p.document.publisher, "kind": p.document.kind,
             "source_url": p.document.source_url, "page": p.page, "heading": p.heading, "text": p.text}
            for p, _ in hits
        ],
    }


def extract_pages(file_name: str, content: bytes) -> list[tuple[int, str]]:
    name = file_name.lower()
    if name.endswith(".pdf") and content.startswith(b"%PDF"):
        from pypdf import PdfReader

        try:
            reader = PdfReader(io.BytesIO(content))
            pages = [(i, (page.extract_text() or "").strip()) for i, page in enumerate(reader.pages, 1)]
        except Exception:
            raise Invalid("This PDF could not be read.")
    elif name.endswith((".txt", ".md")):
        try:
            pages = [(i, t.strip()) for i, t in enumerate(content.decode("utf-8-sig").split("\f"), 1)]
        except UnicodeDecodeError:
            raise Invalid("This text file could not be read. Save it as UTF-8.")
    else:
        raise Invalid("Upload a PDF or text file.")
    pages = [(n, t) for n, t in pages if t]
    if not pages:
        raise Invalid("No readable text was found. Scanned PDFs need text recognition first.")
    return pages


def split_passages(page: int, text: str, size: int = 900) -> list[GuidelinePassage]:
    """Split one page at paragraph or sentence ends. A passage never crosses pages, so citations stay exact."""
    pieces, current = [], ""
    for part in re.split(r"\n\s*\n|(?<=[.!?])\s+", text):
        part = " ".join(part.split())
        if current and len(current) + len(part) > size:
            pieces.append(current)
            current = ""
        current = f"{current} {part}".strip()
    if current:
        pieces.append(current)
    return [GuidelinePassage(page=page, text=p) for p in pieces]


def draft_referral_note(facts: dict) -> str:
    """Fixed template over de-identified facts supplied by the caller. The doctor edits and owns the text."""
    line = lambda items, empty: ", ".join(items) if items else empty  # noqa: E731
    return (
        "DRAFT FOR DOCTOR REVIEW\n"
        f"Adult, {facts['age']} years, {facts['gender']}.\n"
        f"History: {line(facts['conditions'], 'none recorded')}.\n"
        f"Symptoms: {line(facts['symptoms'], 'none reported')}.\n"
        "Request: echocardiography to assess left ventricular function.\n"
        "Clinical question and examination findings: [doctor to complete]"
    )
