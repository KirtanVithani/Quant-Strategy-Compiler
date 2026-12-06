"""Natural-language front end.

Pipeline for every rule section (entry / exit):

1. **Sectioning** – split the description into entry and exit parts using
   trigger words ("enter", "buy", "exit", "sell", ...).
2. **Operand recognition** – regex rules turn phrases such as
   "20-period moving average" into operand placeholders (``@0``) holding a
   structured operand, and record assumptions / clarification questions.
3. **Operator rewriting** – phrases like "crosses above", "is below",
   "at least", "between X and Y" become canonical operator tokens.
4. **Token repair** – fill in implicit subjects ("RSI above 30 and below 70"),
   implicit conjunctions and drop filler words (reporting unknown ones).
5. **Lark parse** – the canonical string is parsed by ``grammar.lark`` into an
   AST, which is then checked semantically (units, percentages, ...).
"""
from __future__ import annotations

import copy
import re
from dataclasses import dataclass, field
from pathlib import Path

from lark import Lark, Transformer, v_args
from lark.exceptions import LarkError

from app.engine.indicators import REGISTRY, normalize_params, operand_label, operand_unit

GRAMMAR = Lark((Path(__file__).parent / "grammar.lark").read_text(), parser="lalr")


# --------------------------------------------------------------------------- #
# Diagnostics
# --------------------------------------------------------------------------- #
@dataclass
class Clarification:
    severity: str  # question | assumption | warning | error
    message: str
    section: str = "general"
    span: str | None = None
    options: list[dict] = field(default_factory=list)  # {label, replacement}
    code: str = ""

    def as_dict(self) -> dict:
        return {
            "severity": self.severity,
            "message": self.message,
            "section": self.section,
            "span": self.span,
            "options": self.options,
            "code": self.code,
        }


class Context:
    def __init__(self, section: str):
        self.section = section
        self.operands: list[dict] = []
        self.notes: list[Clarification] = []

    def add(self, operand: dict) -> str:
        self.operands.append(operand)
        return f" @{len(self.operands) - 1} "

    def note(self, severity: str, message: str, span: str | None = None, options=None, code: str = "") -> None:
        key = (code, span, message)
        if any((n.code, n.span, n.message) == key for n in self.notes):
            return
        self.notes.append(Clarification(severity, message, self.section, span, options or [], code))


def ind(name: str, **params) -> dict:
    return {"kind": "indicator", "name": name, "params": normalize_params(name, params), "offset": 0}


def fld(name: str, offset: int = 0) -> dict:
    return {"kind": "field", "field": name, "offset": offset}


# --------------------------------------------------------------------------- #
# Sectioning
# --------------------------------------------------------------------------- #
ENTRY_RE = r"(?:enter(?:\s+(?:a\s+)?(?:long\s+)?(?:trade|position|long))?|entry(?:\s+(?:rule|condition|signal)s?)?|buy(?:\s+signal)?|go\s+long|open\s+(?:a\s+)?(?:long\s+)?(?:position|trade))"
EXIT_RE = r"(?:exit(?:\s+(?:the\s+)?(?:trade|position))?(?:\s+(?:rule|condition|signal)s?)?|sell(?:\s+signal)?|close\s+(?:the\s+|my\s+)?(?:position|trade)|get\s+out|take\s+profit)"
SECTION_RE = re.compile(rf"\b(?P<entry>{ENTRY_RE})\b|\b(?P<exit>{EXIT_RE})\b", re.I)
LEAD_FILLER = re.compile(
    r"^[\s,:;\-–—.]*(?:(?:rule|condition|signal)s?\s*[:\-]?\s*)?(?:(?:only|just)\s+)?"
    r"(?:when(?:ever)?|if|once|as\s+soon\s+as|after|on|at)?\b[\s,:]*",
    re.I,
)


def split_sections(text: str) -> tuple[list[str], list[str], list[Clarification]]:
    notes: list[Clarification] = []
    matches = list(SECTION_RE.finditer(text))
    entry, exit_ = [], []
    if not matches:
        if text.strip():
            notes.append(Clarification(
                "assumption",
                "No 'enter/buy' or 'exit/sell' words found, so the whole description is treated as the ENTRY rule.",
                "entry", code="no_section_words",
            ))
            entry.append(text)
        return entry, exit_, notes
    head = text[: matches[0].start()].strip(" .,;:\n")
    if head and re.search(r"[a-z]", head, re.I) and len(head.split()) >= 3:
        entry.append(head)
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        body = text[m.end() : end]
        body = LEAD_FILLER.sub("", body, count=1).strip()
        body = re.sub(r"^(?:and|but|then|also)\s+", "", body, flags=re.I)
        body = re.sub(r"\s+(?:and|then|but|,)?\s*$", "", body.strip(" .,;:\n"), flags=re.I)
        if not body:
            continue
        (entry if m.group("entry") else exit_).append(body)
    return entry, exit_, notes


# --------------------------------------------------------------------------- #
# Operand recognition
# --------------------------------------------------------------------------- #
P = r"(\d+)\s*-?\s*(?:period|day|bar|candle|session|week|minute|hour|d)?s?\s*-?\s*"  # "20-period "
MA_WORDS = r"(simple\s+moving\s+average|exponential\s+moving\s+average|exponential\s+ma|moving\s+average|sma|ema|ma|average)"
OPWORD = r"(?:is\s+|are\s+|stays\s+|remains\s+|trades\s+|closes\s+)?"


def _ma_kind(word: str, ctx: Context, span: str, period: int) -> str:
    w = re.sub(r"\s+", " ", word.lower())
    span = re.sub(r"^\s*the\s+", "", span)
    if w in ("ema", "exponential moving average", "exponential ma"):
        return "ema"
    if w in ("sma", "simple moving average"):
        return "sma"
    ctx.note(
        "question",
        f"“{span.strip()}” doesn't say which kind of moving average. I assumed a Simple Moving Average (SMA).",
        span=span.strip(),
        options=[
            {"label": f"Simple — SMA({period})", "replacement": f"{period}-period SMA"},
            {"label": f"Exponential — EMA({period})", "replacement": f"{period}-period EMA"},
        ],
        code="ma_type",
    )
    return "sma"


def recognise_operands(s: str, ctx: Context) -> str:
    # ---- named patterns -------------------------------------------------- #
    def golden(m):
        ctx.note("assumption", "“Golden cross” = 50-period SMA crossing above the 200-period SMA.", span=m.group(0), code="golden")
        return f"{ctx.add(ind('sma', period=50))} crosses_above {ctx.add(ind('sma', period=200))}"

    def death(m):
        ctx.note("assumption", "“Death cross” = 50-period SMA crossing below the 200-period SMA.", span=m.group(0), code="death")
        return f"{ctx.add(ind('sma', period=50))} crosses_below {ctx.add(ind('sma', period=200))}"

    s = re.sub(r"\b(?:a\s+|the\s+)?golden\s+cross(?:\s+(?:occurs|happens|forms))?\b", golden, s)
    s = re.sub(r"\b(?:a\s+|the\s+)?death\s+cross(?:\s+(?:occurs|happens|forms))?\b", death, s)

    def obos(m):
        period = int(m.group(1) or m.group(2) or 14)
        state = m.group(3)
        level, op = (30, "<") if state == "oversold" else (70, ">")
        ctx.note("assumption", f"“{state}” interpreted as RSI({period}) {op} {level} (the conventional threshold).", span=m.group(0).strip(), code=state)
        return f"{ctx.add(ind('rsi', period=period))} {op} {level}"

    s = re.sub(
        rf"\b(?:the\s+)?(?:(?:{P})?(?:rsi|relative\s+strength\s+index)(?:\s*\(\s*(\d+)\s*\))?\s+)?(?:is\s+|becomes\s+|gets\s+)?(oversold|overbought)\b",
        obos, s,
    )

    # ---- ATR (before generic "average") ---------------------------------- #
    def atr_(m):
        period = int(m.group(1) or m.group(2) or 14)
        if not (m.group(1) or m.group(2)):
            ctx.note("assumption", "ATR period not given — using the standard 14 periods.", span=m.group(0).strip(), code="atr_default")
        return ctx.add(ind("atr", period=period))

    s = re.sub(rf"\b(?:the\s+)?(?:{P})?(?:average\s+true\s+range|atr)(?:\s*\(\s*(\d+)\s*\)|(\d+)\b|\b)", lambda m: atr_(_fold(m)), s)

    # ---- volume averages -------------------------------------------------- #
    def vol_avg(m):
        period = int(m.group(1) or m.group(2) or 20)
        if not (m.group(1) or m.group(2)):
            ctx.note("assumption", "Average-volume period not given — using 20 bars.", span=m.group(0).strip(), code="volavg_default")
        return ctx.add(ind("sma", period=period, source="volume"))

    s = re.sub(rf"\b(?:the\s+)?(?:{P})?(?:average|avg|mean|moving\s+average\s+of)\s+(?:daily\s+|trading\s+)?volume(?:\s+(?:over|of)\s+(?:the\s+)?(?:last\s+|past\s+)?(\d+)\s*(?:days|bars|periods|sessions)?)?", vol_avg, s)

    # "its 20-day average" → resolved later against the subject of the comparison
    def subj_avg(m):
        period = int(m.group(1))
        kind = "ema" if "ema" in m.group(2) or "exponential" in m.group(2) else "sma"
        return ctx.add({"kind": "subject_avg", "period": period, "ma": kind, "span": m.group(0).strip()})

    s = re.sub(rf"\b(?:its|their)\s+(?:own\s+)?{P}(moving\s+average|average|sma|ema|mean)\b", subj_avg, s)

    # ---- Bollinger -------------------------------------------------------- #
    def bb(m):
        side = (m.group(2) or m.group(3) or "").lower()
        period = int(m.group(1)) if m.group(1) else 20
        if side == "middle":
            return ctx.add(ind("sma", period=period))
        return ctx.add(ind("bb_upper" if side == "upper" else "bb_lower", period=period, mult=2.0))

    s = re.sub(rf"\b(?:the\s+)?(?:{P})?(?:(upper|lower|middle)\s+(?:bollinger\s+)?band|bollinger\s+(upper|lower|middle)(?:\s+band)?)\b", bb, s)

    # ---- MACD ------------------------------------------------------------- #
    s = re.sub(r"\b(?:the\s+)?macd\s+histogram\b", lambda m: ctx.add(ind("macd_hist")), s)
    s = re.sub(r"\b(?:the\s+)?(?:macd\s+signal(?:\s+line)?|signal\s+line(?:\s+of\s+(?:the\s+)?macd)?|macd(?:'s)?\s+signal)\b", lambda m: ctx.add(ind("macd_signal")), s)
    s = re.sub(r"\b(?:the\s+)?macd(?:\s+line)?\b", lambda m: ctx.add(ind("macd")), s)

    # ---- RSI / volatility / ROC ------------------------------------------ #
    def simple(name: str, default: int, words: str, label: str):
        nonlocal s

        def repl(m):
            period = m.group(1) or m.group(2) or m.group(3)
            if not period:
                if name == "volatility":
                    ctx.note(
                        "question",
                        "“Volatility” can be measured in several ways. I used the standard deviation of bar-to-bar returns over the last 20 bars (not annualised).",
                        span=m.group(0).strip(),
                        options=[
                            {"label": "20-bar volatility", "replacement": "20-period volatility"},
                            {"label": "10-bar volatility", "replacement": "10-period volatility"},
                            {"label": "Use ATR(14) instead", "replacement": "14-period ATR"},
                        ],
                        code="vol_def",
                    )
                else:
                    ctx.note("assumption", f"{label} period not given — using the standard {default} periods.", span=m.group(0).strip(), code=f"{name}_default")
            return ctx.add(ind(name, period=int(period or default)))

        s = re.sub(rf"\b(?:the\s+)?(?:{P})?(?:{words})(?:\s*\(\s*(\d+)\s*\)|(\d+)\b|\s+(?:of|over)\s+(?:the\s+)?(?:last\s+|past\s+)?(\d+)\s*(?:periods|days|bars|sessions)?\b|\b)", repl, s)

    simple("rsi", 14, r"rsi|relative\s+strength\s+index|relative\s+strength", "RSI")
    simple("volatility", 20, r"historical\s+volatility|volatility|standard\s+deviation\s+of\s+returns|std\s*dev", "Volatility")
    simple("roc", 10, r"rate\s+of\s+change|roc|momentum", "Rate of change")

    # ---- highest / lowest ------------------------------------------------- #
    def hilo(m):
        period = int(m.group(1) or m.group(3))
        which = (m.group(2) or m.group(4)).lower()
        name = "highest" if which.startswith("high") else "lowest"
        ctx.note(
            "assumption",
            f"“{m.group(0).strip()}” = the {name} {'high' if name == 'highest' else 'low'} of the previous {period} bars (today's bar excluded, so a breakout is possible).",
            span=m.group(0).strip(), code=f"hilo_{period}_{name}",
        )
        return ctx.add(ind(name, period=period, source="high" if name == "highest" else "low"))

    s = re.sub(
        rf"\b(?:the\s+)?(?:{P}(highest\s+high|lowest\s+low|high|low)s?|(?:highest|lowest)\s+(?:high|low|price)?\s*(?:of|over|in)\s+the\s+(?:last|past|previous)\s+(\d+)\s*(?:days|bars|periods|sessions)?)\b",
        lambda m: hilo(_hilo_fix(m)), s,
    )

    # ---- moving averages -------------------------------------------------- #
    def ma_pre(m):
        period = int(m.group(1))
        return ctx.add(ind(_ma_kind(m.group(2), ctx, m.group(0), period), period=period))

    def ma_post(m):
        period = int(m.group(2))
        return ctx.add(ind(_ma_kind(m.group(1), ctx, m.group(0), period), period=period))

    s = re.sub(rf"\b(?:the\s+)?{P}{MA_WORDS}\b", ma_pre, s)
    s = re.sub(rf"\b(?:the\s+)?{MA_WORDS}\s*(?:\(\s*|of\s+(?:the\s+)?(?:last\s+)?|over\s+(?:the\s+)?(?:last\s+)?)?(\d+)(?:\s*\))?(?:\s*(?:periods|days|bars|sessions)\b)?", ma_post, s)

    def ma_bare(m):
        w = m.group(1)
        if w == "average":
            return m.group(0)
        kind = "ema" if w == "ema" or "exponential" in w else "sma"
        ctx.note(
            "question",
            f"“{m.group(0).strip()}” has no period. I assumed 20 bars — how many bars should it average?",
            span=m.group(0).strip(),
            options=[{"label": f"{n} bars", "replacement": f"{n}-period {kind.upper()}"} for n in (10, 20, 50, 200)],
            code="ma_period",
        )
        if kind == "sma" and w not in ("sma", "simple moving average"):
            _ma_kind(w, ctx, m.group(0), 20)
        return ctx.add(ind(kind, period=20))

    s = re.sub(rf"\b(?:the\s+)?{MA_WORDS}\b", ma_bare, s)

    # ---- price fields ----------------------------------------------------- #
    s = re.sub(r"\b(?:closes|closed|closing)\s+(?=(?:above|below|over|under|higher|lower|at)\b)", "", s)
    FIELD = r"(closing\s+price|close\s+price|close|opening\s+price|open\s+price|open|high|low|volume|price)"

    def fname(w: str) -> str:
        w = w.lower()
        if w.startswith("clos") or w == "price":
            return "close"
        if w.startswith("open"):
            return "open"
        return w

    s = re.sub(rf"\b(?:the\s+)?(?:previous|prior|last|yesterday'?s?|preceding)\s+(?:bar'?s\s+|day'?s\s+|session'?s\s+)?{FIELD}\b",
               lambda m: ctx.add(fld(fname(m.group(1)), 1)), s)
    s = re.sub(rf"\b(?:the\s+)?{FIELD}\s+(\d+)\s+(?:bars|days|periods|sessions|candles)\s+ago\b",
               lambda m: ctx.add(fld(fname(m.group(1)), int(m.group(2)))), s)

    def price(m):
        ctx.note("assumption", "“price” is interpreted as the closing price of each bar.", span=m.group(0).strip(), code="price_close")
        return ctx.add(fld("close"))

    s = re.sub(r"\b(?:the\s+)?(?:closing\s+price|close\s+price|last\s+price)\b", lambda m: ctx.add(fld("close")), s)
    s = re.sub(r"\b(?:the\s+)?(?:opening\s+price|open\s+price)\b", lambda m: ctx.add(fld("open")), s)
    s = re.sub(r"\b(?:the\s+)?(?:stock\s+|share\s+|current\s+|market\s+)?price\b", price, s)
    s = re.sub(r"\b(?:the\s+)?close\b", lambda m: ctx.add(fld("close")), s)
    s = re.sub(r"\b(?:the\s+)?open\b(?!\s+(?:a|position|trade|long))", lambda m: ctx.add(fld("open")), s)
    s = re.sub(r"\b(?:today'?s|the|daily|bar'?s|current|session'?s)\s+(high|low)\b", lambda m: ctx.add(fld(m.group(1))), s)
    s = re.sub(r"\b(?:the\s+)?(?:trading\s+|daily\s+)?volume\b", lambda m: ctx.add(fld("volume")), s)

    # ---- rising / falling ------------------------------------------------- #
    def trend(m, up: bool):
        k = int(m.group(1))
        lagged = copy.deepcopy(ctx.operands[k])
        lagged["offset"] = int(lagged.get("offset", 0)) + 1
        return f" @{k} {'>' if up else '<'} {ctx.add(lagged)}"

    s = re.sub(r"@(\d+)\s+(?:is\s+|are\s+)?(?:rising|increasing|going\s+up|trending\s+up|sloping\s+up(?:ward)?|turning\s+up|moving\s+up)\b", lambda m: trend(m, True), s)
    s = re.sub(r"@(\d+)\s+(?:is\s+|are\s+)?(?:falling|decreasing|declining|going\s+down|trending\s+down|sloping\s+down(?:ward)?|turning\s+down|moving\s+down)\b", lambda m: trend(m, False), s)
    return s


def _fold(m):
    """ATR regex has 3 period groups; present them as a 2-group match."""
    class M:
        def __init__(self, m):
            self.m = m

        def group(self, i):
            if i == 0:
                return self.m.group(0)
            if i == 1:
                return self.m.group(1)
            if i == 2:
                return self.m.group(2) or self.m.group(3)
    return M(m)


def _hilo_fix(m):
    class M:
        def __init__(self, m):
            self.m = m

        def group(self, i):
            g = self.m.group
            if i == 0:
                return g(0)
            if i == 1:
                return g(1)
            if i == 2:
                return g(2)
            if i == 3:
                return g(3)
            if i == 4:
                txt = g(0).lower()
                return "highest" if "highest" in txt else "lowest"
    return M(m)


# --------------------------------------------------------------------------- #
# Operators
# --------------------------------------------------------------------------- #
NUM = r"(-?\d+(?:\.\d+)?\s*%?)"


def rewrite_operators(s: str, ctx: Context) -> str:
    s = re.sub(r"(\d)\s*(?:percent|per\s*cent|pct)\b", r"\1%", s)
    s = re.sub(r"(\d)\s+%", r"\1%", s)

    # between X and Y
    def between(m):
        k, a, b = m.group(1), m.group(2), m.group(3)
        return f" ( @{k} >= {a} and @{k} <= {b} ) "

    s = re.sub(rf"@(\d+)\s+(?:is\s+|stays\s+|remains\s+|trades\s+)?(?:between|within)\s+{NUM}\s+(?:and|to|-)\s+{NUM}", between, s)
    s = re.sub(rf"@(\d+)\s+(?:is\s+|stays\s+)?outside\s+(?:of\s+)?{NUM}\s+(?:and|to|-)\s+{NUM}",
               lambda m: f" ( @{m.group(1)} < {m.group(2)} or @{m.group(1)} > {m.group(3)} ) ", s)

    def soft_cross(direction: str):
        def repl(m):
            word = m.group(0).strip()
            state = "is above" if direction == "above" else "is below"
            ctx.note(
                "question",
                f"“{word}” could mean the moment it crosses {direction} (a single-bar event) or simply that it is {direction} (a state that can last many bars). I treated it as a crossover.",
                span=word,
                options=[
                    {"label": f"Crossover (crosses {direction})", "replacement": f"crosses {direction}"},
                    {"label": f"State ({state})", "replacement": state},
                ],
                code=f"soft_cross_{word}",
            )
            return " CA " if direction == "above" else " CB "
        return repl

    rules: list[tuple[str, object]] = [
        (r"\b(?:crosses|crossed|cross|crossing)\s+(?:above|over|up\s+(?:through|over|above)|upwards?\s+(?:through|over|above))\b", " CA "),
        (r"\b(?:crosses|crossed|cross|crossing)\s+(?:below|under|down\s+(?:through|under|below)|downwards?\s+(?:through|below))\b", " CB "),
        (r"\b(?:breaks|broke|break|breaking)\s+(?:out\s+)?(?:above|over|through)\b", " CA "),
        (r"\b(?:breaks|broke|break|breaking)\s+(?:down\s+)?(?:below|under)\b", " CB "),
        (r"\b(?:rises|rose|climbs|climbed|moves|moved|goes|went|jumps|jumped|gets)\s+(?:above|over|past)\b", soft_cross("above")),
        (r"\b(?:falls|fell|drops|dropped|dips|dipped|moves|moved|goes|went|slips|slipped|gets)\s+(?:below|under|beneath)\b", soft_cross("below")),
        (r"(?:\bis\s+|\bare\s+)?(?:\bgreater\s+than\s+or\s+equal\s+to\b|\bat\s+least\b|\bno\s+less\s+than\b|\bnot\s+below\b|\bnot\s+less\s+than\b|\bnot\s+under\b|>=|≥|=>)", " GE "),
        (r"(?:\bis\s+|\bare\s+)?(?:\bless\s+than\s+or\s+equal\s+to\b|\bat\s+most\b|\bno\s+more\s+than\b|\bnot\s+above\b|\bnot\s+greater\s+than\b|\bnot\s+over\b|\bdoes\s+not\s+exceed\b|<=|≤|=<)", " LE "),
        (r"(?:\bis\s+|\bare\s+)?(?:\bnot\s+equal\s+to\b|\bdifferent\s+from\b|!=|≠)", " NE "),
        (r"(?:\bis\s+|\bare\s+)?(?:\bequal\s+to\b|\bequals\b|==|=)", " EQ "),
        (r"(?:\bis\s+|\bare\s+)?(?:\b(?:trading\s+|stays\s+|remains\s+|holds\s+)?(?:above|greater\s+than|more\s+than|higher\s+than|bigger\s+than|larger\s+than|exceeds|exceeding|exceeded|over|beyond)\b|>)", " GT "),
        (r"(?:\bis\s+|\bare\s+)?(?:\b(?:trading\s+|stays\s+|remains\s+|holds\s+)?(?:below|less\s+than|lower\s+than|smaller\s+than|under|beneath|fewer\s+than)\b|<)", " LT "),
    ]
    for pattern, repl in rules:
        s = re.sub(pattern, repl, s)

    s = re.sub(r"\b(?:does\s+not|doesn't|did\s+not|didn't|has\s+not|hasn't|is\s+not|isn't|not)\s+(?=CA|CB|GT|LT|EQ)", " not ", s)
    s = re.sub(r"\bunless\b", " and not ", s)
    s = re.sub(r"\b(?:and\s+also|as\s+well\s+as|and|but|while|whilst|as\s+long\s+as|provided\s+(?:that)?|with|plus|along\s+with|&&|&)\b", " and ", s)
    s = re.sub(r"&&|&", " and ", s)
    s = re.sub(r"\b(?:or\s+else|or)\b|\|\|", " or ", s)
    s = re.sub(r"\b(?:either|both)\b", " ", s)
    for tok, sym in (("CA", "crosses_above"), ("CB", "crosses_below"), ("GE", ">="), ("LE", "<="), ("NE", "!="), ("EQ", "=="), ("GT", ">"), ("LT", "<")):
        s = re.sub(rf"\b{tok}\b", f" {sym} ", s)
    return s


# --------------------------------------------------------------------------- #
# Token repair
# --------------------------------------------------------------------------- #
TOKEN_RE = re.compile(
    r"(?P<ref>@\d+)|(?P<num>-?\d+(?:\.\d+)?%?)|(?P<op>crosses_above|crosses_below|>=|<=|!=|==|>|<)"
    r"|(?P<logic>\band\b|\bor\b|\bnot\b)|(?P<paren>[()])|(?P<word>[a-z']+)|(?P<other>\S)",
)
STOPWORDS = set(
    """
    is are be the a an of its it their when if then also only just this that
    value values level line price's bar bars candle candles current today today's
    period periods day days daily long trade position signal rule rules condition conditions
    should must will would needs need to require requires required has have
    and also at in on by for than does do any my we i you there time
    stays remains trades trading closes stock market reading indicator
    becomes gets currently already still strictly
    """.split()
)


def repair_tokens(s: str, ctx: Context) -> str:
    tokens: list[tuple[str, str]] = []
    unknown: list[str] = []
    for m in TOKEN_RE.finditer(s):
        kind = m.lastgroup
        val = m.group(0)
        if kind == "word":
            if val not in STOPWORDS:
                unknown.append(val)
            continue
        if kind == "other":
            if val not in ",.;:!?\"'":
                unknown.append(val)
            continue
        if kind == "num":
            val = val.replace(" ", "")
        tokens.append((kind, val))

    if unknown:
        uniq = list(dict.fromkeys(unknown))
        ctx.note(
            "warning",
            f"I didn't understand and ignored: {', '.join(repr(u) for u in uniq[:8])}. Rephrase if these words matter.",
            code="unknown_words",
        )

    out: list[tuple[str, str]] = []
    last_subject: str | None = None
    pending_close = False
    i = 0

    def condition_complete() -> bool:
        return len(out) >= 3 and out[-1][0] in ("ref", "num") and out[-2][0] == "op" and out[-3][0] in ("ref", "num")

    while i < len(tokens):
        kind, val = tokens[i]
        if kind == "op":
            prev = out[-1][0] if out else None
            if prev in (None, "logic", "paren") and (not out or out[-1][1] != ")"):
                if last_subject is None:
                    ctx.note("error", f"Found the comparison “{val}” without anything to compare.", code="dangling_op")
                    i += 1
                    continue
                out.append(("ref", last_subject))
            elif prev == "op":
                i += 1
                continue
        elif kind == "logic" and val == "not" and i + 1 < len(tokens) and tokens[i + 1][0] == "op" and out and out[-1][0] == "ref":
            subject = out.pop()
            out.extend([("logic", "not"), ("paren", "("), subject])
            pending_close = True
            i += 1
            continue
        elif kind in ("ref", "num"):
            if condition_complete():
                out.append(("logic", "and"))
            elif out and out[-1][0] in ("ref", "num"):
                # two operands in a row without an operator: keep the latest
                out.pop()
            if kind == "ref" and (i + 1 < len(tokens) and tokens[i + 1][0] == "op"):
                last_subject = val
        elif kind == "paren" and val == "(":
            if condition_complete() or (out and out[-1][1] == ")"):
                out.append(("logic", "and"))
        elif kind == "logic" and val in ("and", "or"):
            if not out or out[-1][0] == "logic" and out[-1][1] in ("and", "or") or out[-1][1] == "(":
                i += 1
                continue
        out.append((kind, val))
        if pending_close and kind in ("ref", "num") and len(out) >= 2 and out[-2][0] == "op":
            out.append(("paren", ")"))
            pending_close = False
        i += 1

    if pending_close:
        out.append(("paren", ")"))
    while out and (out[-1][0] in ("logic", "op") or out[-1][1] == "("):
        out.pop()

    # balance parentheses
    balanced: list[tuple[str, str]] = []
    depth = 0
    for kind, val in out:
        if val == ")":
            if depth == 0 or (balanced and balanced[-1][1] == "("):
                if balanced and balanced[-1][1] == "(":
                    balanced.pop()
                    depth -= 1
                continue
            depth -= 1
        elif val == "(":
            depth += 1
        balanced.append((kind, val))
    while balanced and (balanced[-1][0] in ("logic", "op") or balanced[-1][1] == "("):
        if balanced[-1][1] == "(":
            depth -= 1
        balanced.pop()
    balanced += [("paren", ")")] * max(depth, 0)
    out = balanced

    # Mixed AND / OR at the same depth?
    depth, seen = 0, {}
    for kind, val in out:
        if val == "(":
            depth += 1
        elif val == ")":
            depth -= 1
        elif kind == "logic" and val in ("and", "or"):
            seen.setdefault(depth, set()).add(val)
    if any(len(v) > 1 for v in seen.values()):
        ctx.note(
            "question",
            "This rule mixes AND and OR without brackets. I applied the standard rule (AND binds tighter): “A and B or C” = “(A and B) or C”. Add brackets if you meant “A and (B or C)”.",
            code="and_or_precedence",
        )
    return " ".join(v for _, v in out)


# --------------------------------------------------------------------------- #
# Lark → AST
# --------------------------------------------------------------------------- #
class ToAST(Transformer):
    def __init__(self, operands: list[dict]):
        super().__init__()
        self.operands = operands

    def ref(self, items):
        return copy.deepcopy(self.operands[int(str(items[0])[1:])])

    def number(self, items):
        raw = str(items[0])
        pct = len(items) > 1
        return {"kind": "number", "value": float(raw), "display": f"{raw}%" if pct else raw, "percent": pct}

    @v_args(inline=True)
    def condition(self, left, op, right):
        op = str(op)
        if op.startswith("crosses_"):
            return {"type": "cross", "direction": op.split("_")[1], "left": left, "right": right}
        return {"type": "compare", "op": op, "left": left, "right": right}

    def and_(self, items):
        if len(items) == 1:
            return items[0]
        return {"type": "logic", "op": "and", "children": _flatten(items, "and")}

    def or_(self, items):
        if len(items) == 1:
            return items[0]
        return {"type": "logic", "op": "or", "children": _flatten(items, "or")}

    def not_(self, items):
        return {"type": "not", "child": items[0]}


def _flatten(items, op):
    out = []
    for it in items:
        if it.get("type") == "logic" and it.get("op") == op:
            out.extend(it["children"])
        else:
            out.append(it)
    return out


FLIP = {">": "<", "<": ">", ">=": "<=", "<=": ">=", "==": "==", "!=": "!="}


def semantic_pass(node: dict, ctx: Context) -> dict:
    t = node["type"]
    if t == "logic":
        node["children"] = [semantic_pass(c, ctx) for c in node["children"]]
        return node
    if t == "not":
        node["child"] = semantic_pass(node["child"], ctx)
        return node

    left, right = node["left"], node["right"]
    # resolve "its N-day average"
    for side, other in (("right", left), ("left", right)):
        op = node[side]
        if op["kind"] == "subject_avg":
            src = other.get("field") if other["kind"] == "field" else "close"
            if other["kind"] == "indicator":
                ctx.note("warning", f"“{op['span']}” refers to an average of an indicator; using the average of the closing price instead.", span=op["span"], code="subj_avg")
            node[side] = ind(op["ma"], period=op["period"], source=src or "close")
    left, right = node["left"], node["right"]

    if left["kind"] == "number" and right["kind"] == "number":
        ctx.note("error", f"The condition compares two plain numbers ({left['display']} vs {right['display']}); one side should be a price or indicator.", code="num_num")
    if left["kind"] == "number" and right["kind"] != "number":
        node["left"], node["right"] = right, left
        if t == "compare":
            node["op"] = FLIP[node["op"]]
        else:
            node["direction"] = "below" if node["direction"] == "above" else "above"
        left, right = node["left"], node["right"]

    if right["kind"] == "number":
        unit = operand_unit(left)
        label = operand_label(left)
        if unit == "ratio":
            if right.get("percent"):
                right["value"] = right["value"] / 100.0
            elif abs(right["value"]) >= 1:
                ctx.note(
                    "question",
                    f"{label} is measured as a fraction (0.02 = 2%). I read “{right['display']}” as {right['display']}%. Is that right?",
                    span=None,
                    code=f"ratio_scale_{label}_{right['display']}",
                )
                right["display"] = f"{right['display']}%"
                right["value"] = right["value"] / 100.0
                right["percent"] = True
        elif right.get("percent"):
            if unit == "index":
                ctx.note("assumption", f"{label} is already on a 0–100 scale, so “{right['display']}” was read as {right['value']:g}.", code="pct_index")
                right["display"] = f"{right['value']:g}"
                right["percent"] = False
            else:
                ctx.note(
                    "warning",
                    f"Comparing {label} (a {unit}) with a percentage ({right['display']}) is unusual — {label} is not a percentage. The raw number {right['value']:g} was used.",
                    code="pct_price",
                )
                right["percent"] = False
        if unit == "index" and not (0 <= right["value"] <= 100):
            ctx.note("warning", f"{label} always lies between 0 and 100, so comparing it with {right['display']} can never be true or is always true.", code="index_range")
    else:
        lu, ru = operand_unit(left), operand_unit(right)
        if lu != ru:
            ctx.note(
                "warning",
                f"{operand_label(left)} ({lu}) and {operand_label(right)} ({ru}) are measured in different units, so comparing them directly is usually not meaningful.",
                code=f"unit_{lu}_{ru}",
            )
    if t == "compare" and node["op"] == "==":
        ctx.note("warning", "Exact equality between real-valued prices or indicators is rarely true; consider ≥ or ≤ instead.", code="equality")
    return node


def assign_ids(node: dict | None, prefix: str, counter: list[int] | None = None) -> None:
    if node is None:
        return
    counter = counter if counter is not None else [0]
    counter[0] += 1
    node["id"] = f"{prefix}{counter[0]}"
    if node["type"] == "logic":
        for c in node["children"]:
            assign_ids(c, prefix, counter)
    elif node["type"] == "not":
        assign_ids(node["child"], prefix, counter)


def compile_section(texts: list[str], section: str) -> tuple[dict | None, list[Clarification], list[str]]:
    ctx = Context(section)
    canon_parts: list[str] = []
    for raw in texts:
        s = " " + raw.lower().replace("’", "'").replace("–", "-").replace("—", "-") + " "
        s = re.sub(r"(?<!\d)\.(?!\d)|;|\n", " and ", s)
        s = recognise_operands(s, ctx)
        s = rewrite_operators(s, ctx)
        canon = repair_tokens(s, ctx)
        if canon:
            canon_parts.append(f"( {canon} )" if len(texts) > 1 else canon)
    canonical = " and ".join(canon_parts)
    if not canonical:
        return None, ctx.notes, []
    try:
        tree = GRAMMAR.parse(canonical)
        ast = ToAST(ctx.operands).transform(tree)
    except LarkError as e:  # pragma: no cover - message path
        ctx.note(
            "error",
            "I couldn't turn this into a complete rule. Each condition needs the form “<indicator or price> <comparison> <indicator, price or number>”, e.g. “RSI(14) is below 30”.",
            code="parse_error",
        )
        return None, ctx.notes, [canonical, str(e).splitlines()[0]]
    ast = semantic_pass(ast, ctx)
    if len(texts) > 1:
        ctx.note("assumption", f"Several {section} sentences were found; all of them must be true (combined with AND).", code="multi_section")
    return ast, ctx.notes, [canonical]
