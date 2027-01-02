"""Catches figures and dates the model filled in that the person never gave.

A small model likes to complete a form: asked for a savings pot, it adds a date
to reach the goal by. Every number and date it supplies is looked for in the
person's own words. One that is not there is left out, or, where the form cannot
do without it, kept for the person to check, so auto mode never saves a guess.
"""
import re
from datetime import date
from decimal import Decimal, InvalidOperation

from django.utils import timezone

_UNITS = ("zero one two three four five six seven eight nine ten eleven twelve thirteen "
          "fourteen fifteen sixteen seventeen eighteen nineteen").split()
_TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split()
_ORDINALS = ("first second third fourth fifth sixth seventh eighth ninth tenth eleventh "
             "twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth "
             "nineteenth twentieth").split()
_WORDS = {**{word: n for n, word in enumerate(_UNITS)},
          **{word: n * 10 for n, word in enumerate(_TENS, start=2)}}
_SCALES = {"k": 1000, "grand": 1000, "thousand": 1000, "m": 1000000, "million": 1000000}
# Words that stand for a number in some field.
_MEANS = {"monthly": 1, "quarterly": 3, "yearly": 12, "annual": 12, "annually": 12,
          "once": 0, "week": 7, "fortnight": 14}
# How each way of repeating may be put. Monthly is what a bill is unless said.
_FREQUENCY = {"weekly": r"week", "quarterly": r"quarter|(three|3) months",
              "yearly": r"year|annual|annum"}
_RELATIVE = re.compile(
    r"\b(yesterday|tomorrow|tonight|last|next|ago|fortnight|monday|tuesday|wednesday|"
    r"thursday|friday|saturday|sunday|end of (the )?(week|month|year)|"
    r"in (a|an|\d+|one|two|three|four|five|six|twelve) (day|week|month|year)s?)\b")
# A question about a file that asks for nothing to be recorded.
ASKS_ONLY = re.compile(
    r"^(?!.*\b(add|put|enter|record|import|save|set|create|change|update|delete|remove|mark)\b)"
    r"\s*(what|how|which|who|when|why|is|are|do|does|did|total|sum|summari[sz]e|explain)\b", re.I)
_MONTHS = ("january february march april may june july august september october "
           "november december").split()


def _numbers(text):
    """Every number the person wrote, in figures or in words."""
    found = set()
    for figure, scale in re.findall(r"(\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?|\d+(?:\.\d+)?)(?:\s*(k|m|grand|thousand|million)\b)?", text):
        value = Decimal(figure.replace(",", ""))
        found.add(value)
        if scale:
            found.add(value * _SCALES[scale])
    total = part = 0
    counting = False
    for word in [*re.findall(r"[a-z]+", text), ""]:
        if word in _WORDS:
            part, counting = part + _WORDS[word], True
        elif word == "hundred":
            part, counting = (part or 1) * 100, True
        elif word in ("thousand", "million") and counting:
            total, part = total + (part or 1) * _SCALES[word], 0
        elif counting and word != "and":
            found.add(Decimal(total + part))
            total = part = 0
            counting = False
        if word in _ORDINALS:
            found.add(Decimal(_ORDINALS.index(word) + 1))
        if word in _MEANS:
            found.add(Decimal(_MEANS[word]))
    return found


def _said_number(value, text):
    try:
        return Decimal(value) in _numbers(text)
    except InvalidOperation:
        return False


def _said_date(value, text):
    try:
        day = date.fromisoformat(value)
    except ValueError:
        return False
    today = timezone.localdate()
    if day == today or value in text or _RELATIVE.search(text):
        return True
    if day.year != today.year and str(day.year) in text:
        return True
    name = _MONTHS[day.month - 1]
    # "may" is usually the verb, so it needs a date around it.
    month = (r"\b(in|by|until|from|of) may\b|\bmay \d|\d(st|nd|rd|th)? may\b" if name == "may"
             else rf"\b({name}|{name[:3]})\b")
    return bool(
        re.search(month, text)
        or re.search(rf"\b{day.day}(st|nd|rd|th)\b", text)
        or re.search(rf"\b(0?{day.day}[/.]0?{day.month}|0?{day.month}[/.]0?{day.day})\b", text)
        or (day.day <= len(_ORDINALS) and re.search(rf"\b{_ORDINALS[day.day - 1]}\b", text)))


def check_guesses(forms, said):
    """Change `forms` in place so that nothing in them was made up. `said` is
    what the person typed, this time and just before."""
    text = said.lower()
    today = timezone.localdate().isoformat()
    # What the app itself fills in when nothing is said.
    usual = {"date": today, "start_date": today, "every_months": "12", "remind_days": "30"}
    for form in forms:
        guessed, left_out = [], []
        for field in form["fields"]:
            kind, value = field["type"], field["value"]
            if field["key"] == "frequency" and value != field.get("was") \
                    and value in _FREQUENCY and not re.search(_FREQUENCY[value], text):
                field["value"] = field.get("was", "monthly")
                left_out.append(field["label"])
                continue
            if kind not in ("amount", "day", "number", "date") or not value:
                continue
            if value in (field.get("was"), usual.get(field["key"])):
                continue
            if (_said_date if kind == "date" else _said_number)(value, text):
                continue
            if field["required"]:
                guessed.append(field["label"])
            else:
                field["value"] = field.get("was", usual.get(field["key"], ""))
                # A new bill starting today is the usual thing, not worth a note.
                if field["key"] != "start_date":
                    left_out.append(field["label"])
        # Marking a month paid has no field for the month, only a fixed choice.
        month = form["base"].get("month")
        if month:
            chosen = date(form["base"]["year"], month, 1)
            now = timezone.localdate()
            if (chosen.year, chosen.month) != (now.year, now.month) \
                    and not _said_date(chosen.isoformat(), text):
                guessed.append("the month")
        notes = [form["note"]] if form["note"] else []
        if left_out:
            notes.append(f"Left out, as you did not give it: {', '.join(left_out)}.")
        if guessed:
            form["ask"] = True
            notes.append(f"Check what you did not give: {', '.join(guessed)}.")
        form["note"] = " ".join(notes)
