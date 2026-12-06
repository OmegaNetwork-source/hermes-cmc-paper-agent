"""Render a captioned demo MP4 from REAL run output (demo/*.txt, evidence/*). Needs Pillow + ffmpeg.
Usage: python demo/render_demo.py <out.mp4>"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
W, H = 1920, 1080
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
SANS_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
BG, FG, ACC, DIM, GREEN, RED = (11, 14, 22), (230, 234, 242), (56, 97, 251), (140, 150, 170), (52, 211, 153), (248, 113, 113)


def font(p, s):
    return ImageFont.truetype(p, s)


def wrap(text, width):
    out = []
    for line in text.splitlines():
        while len(line) > width:
            cut = line.rfind(" ", 0, width)
            cut = cut if cut > width // 2 else width
            out.append(line[:cut]); line = "   " + line[cut:].lstrip()
        out.append(line)
    return out


def slide(title, body_lines, caption, mono=True, color_rules=None):
    im = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, W, 8], fill=ACC)
    d.text((80, 50), "HERMES  x  CoinMarketCap API", font=font(SANS_B, 30), fill=ACC)
    d.text((80, 100), title, font=font(SANS_B, 54), fill=FG)
    y = 200
    f = font(MONO if mono else SANS, 26 if mono else 40)
    step = 36 if mono else 60
    if mono:
        d.rounded_rectangle([60, 185, W - 60, 900], radius=18, fill=(18, 23, 36), outline=(40, 48, 70))
        y = 210
    for line in body_lines[:19 if mono else 11]:
        col = FG
        for key, c in (color_rules or {}).items():
            if line.lstrip().startswith(key):
                col = c
        d.text((90 if mono else 80, y), line, font=f, fill=col)
        y += step
    d.rectangle([0, 930, W, H], fill=(0, 0, 0))
    cf = font(SANS_B, 38)
    lines = wrap(caption, 80)
    cy = 930 + (150 - 50 * len(lines)) // 2
    for l in lines:
        tw = d.textlength(l, font=cf)
        d.text(((W - tw) / 2, cy), l, font=cf, fill=(255, 255, 255)); cy += 50
    return im


def main(out):
    c1 = (ROOT / "demo/run_output_cycle1.txt").read_text()
    c2 = (ROOT / "demo/run_output_cycle2.txt").read_text()
    calls = [json.loads(l) for l in (ROOT / "evidence/api_calls.jsonl").read_text().splitlines()]
    mcp = [json.loads(l) for l in (ROOT / "evidence/mcp_session.jsonl").read_text().splitlines()]
    rules = {"REGIME": (250, 204, 21), "PLAN": ACC, "ORDER": GREEN, "PAPER": (167, 139, 250), "$": DIM, "WHY": DIM, "CALLS": DIM}

    def term(txt, cmd, width=110):
        return [f"$ {cmd}", ""] + wrap(txt.strip(), width)

    c1_lines = [l for l in c1.strip().splitlines()]
    call_lines, i, first = [], 0, calls[:15]  # cycle 1
    while i < len(first):
        c, retries = first[i], 0
        while i + 1 < len(first) and first[i + 1]["url"] == c["url"] and c["http_status"] == 429:
            retries += 1; i += 1; c = first[i]
        url = c["url"].replace("https://pro-api.coinmarketcap.com", "")[:66]
        tag = f"429 x{retries} -> {c['http_status']}" if retries else str(c["http_status"])
        call_lines.append(f"GET {url:<67} {tag:>13} {c['latency_ms']:>4}ms")
        i += 1
    reg = json.loads(mcp[2]["result"]["content"][0]["text"])
    mcp_lines = ['> {"method":"tools/list"}', "< tools: " + ", ".join(t["name"] for t in mcp[1]["result"]["tools"]), "",
                 '> {"method":"tools/call","params":{"name":"cmc_market_regime"}}',
                 f"< label={reg['label']}  risk={reg['risk_score']}  fear_greed={reg['fear_greed']} ({reg['fear_greed_label']})",
                 f"  total_mcap=${reg['total_mcap_usd']/1e12:.2f}T ({reg['total_mcap_24h_pct']:+.2f}%)  btc_dom={reg['btc_dominance']}%",
                 f"  altseason={reg['altcoin_season_index']}  cmc20_24h={reg['cmc20_24h_pct']}%", ""] + ["  - " + r for r in reg["reasons"]]

    slides = [
        (slide("Hermes CMC Paper Agent", ["An autonomous, explainable crypto trading agent",
                                          "that reads the market through the CoinMarketCap API",
                                          "and trades a PAPER portfolio.", "",
                                          "Track: AI Agents and Automation", "#BuildwithCMC"],
               "Built by Richard for the Build with CMC API Hackathon", mono=False), 5),
        (slide("Observe > Orient > Decide > Act > Explain",
               ["1. Observe: CMC listings, quotes, history, global metrics,", "    Fear & Greed, Altcoin Season, CMC20",
                "2. Orient: market regime + asset scores", "3. Decide: deterministic risk policy (auditable)",
                "4. Act: paper broker with fees + slippage", "5. Explain: LLM narrates, never decides"],
               "Data decides the trades. The LLM only explains them.", mono=False), 7),
        (slide("Live run: one paper cycle", term("\n".join(c1_lines[:3]), "python -m hermes_cmc --evidence evidence run --mode paper"), "Live CMC data on Dec 6: Fear & Greed 3, market cap up 7.5%, CMC20 up 8.6%. Regime: CAPITULATION", color_rules=rules), 9),
        (slide("Decisions, sized and explained", wrap("\n".join(c1_lines[1:7]), 110), "Confirmed bounce in extreme fear: staged buys in SOL, ETH and HYPE, inverse-vol sized, 20% cap", color_rules=rules), 9),
        (slide("Real CoinMarketCap API calls", call_lines + ["", "429 = keyless rate limit: the client backs off and retries automatically."], "Every request and response is logged to evidence/ with any API key redacted"), 9),
        (slide("Agent tools over MCP", mcp_lines, "Any MCP client (Claude, Cursor) can ask Hermes for the live regime or a dry-run plan"), 8),
        (slide("Second cycle: state persists", term(c2.split("CALLS")[0].strip(), "python -m hermes_cmc run --mode paper"), "Positions are marked to live CMC prices. No churn when the plan already matches", color_rules=rules), 7),
        (slide("Safe by design", ["- Paper and dry-run only: live mode does not exist", "- No exchange SDKs, no wallets, no private keys",
                                  "- Keyless CMC API out of the box; CMC_API_KEY optional", "- Python stdlib only, 13 offline tests",
                                  "- Stop-loss -12%, take-profit +25%, 20% per-name cap", "", "Code, evidence and docs on GitHub  |  #BuildwithCMC"],
               "Hermes: CoinMarketCap data in, explainable paper trades out", mono=False), 6),
    ]
    with tempfile.TemporaryDirectory() as td:
        inputs, filt = [], []
        for i, (im, dur) in enumerate(slides):
            p = Path(td) / f"s{i}.png"; im.save(p)
            inputs += ["-loop", "1", "-t", str(dur), "-i", str(p)]
        # crossfades
        fade = 0.5
        last, offset = "[0:v]", 0.0
        for i in range(1, len(slides)):
            offset += slides[i - 1][1] - fade
            tag = f"[x{i}]"
            filt.append(f"{last}[{i}:v]xfade=transition=fade:duration={fade}:offset={offset:.2f}{tag}")
            last = tag
        filt.append(f"{last}format=yuv420p[v]")
        cmd = ["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(filt), "-map", "[v]",
               "-r", "30", "-c:v", "libx264", "-crf", "20", "-movflags", "+faststart", out]
        subprocess.run(cmd, check=True)
        slides[2][0].save(Path(out).with_name("thumbnail.png"))
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "hermes-cmc-demo.mp4")
