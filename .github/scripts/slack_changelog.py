import argparse
from html import escape
import json
import os
from pathlib import Path
import re
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


CHANGELOG_FILE = "docs/changelog.mdx"
DOCS_URL = "https://docs.flexprice.io"
CHANGELOG_URL = f"{DOCS_URL}/{CHANGELOG_FILE.removesuffix('.mdx')}"
UPDATE = re.compile(r'<Update\b[^>]*\blabel="([^"]+)"[^>]*>(.*?)</Update>', re.S)
FEATURE_HEADING = re.compile(r"^[ \t]*##[ \t]+(.+)$", re.M)
FEATURE_INTRO_END = re.compile(r"\n\s*\n|^[ \t]*(?:<|[*-] )", re.M)
ACCORDION = re.compile(r'<Accordion title="([^"]+)">(.*?)</Accordion>', re.S)
BULLET = re.compile(r"^[ \t]*[*-][ \t]+", re.M)
MARKDOWN_LINK = re.compile(r'\[([^\]]+)\]\(([^\s)]+)\)')
SENTENCE_END = re.compile(r"(?<=[.!?])(?<!e\.g\.)(?<!i\.e\.)\s+(?=[A-Z])")
LINK_LABEL = "Read the full changelog"


def clean_text(text):
    text = MARKDOWN_LINK.sub(r"\1", text).replace("**", "").replace("`", "")
    text = re.sub(r"\s*\u2014\s*", ": ", text)
    return " ".join(text.split())


def summarize(text):
    return SENTENCE_END.split(clean_text(text), maxsplit=1)[0]


def digest_sections(body):
    body = re.sub(r"\{/\*.*?\*/\}|<Frame\b[^>]*>.*?</Frame>", "", body, flags=re.S)
    features, _, other_changes = body.partition("<AccordionGroup")
    feature_parts = FEATURE_HEADING.split(features)
    highlights = []
    for title, text in zip(feature_parts[1::2], feature_parts[2::2]):
        text = text.strip()
        if first_bullet := BULLET.match(text):
            text = re.sub(r"^\*\*[^*\n]+\*\*:[ \t]*", "", text[first_bullet.end():])
        introduction = FEATURE_INTRO_END.split(text, maxsplit=1)[0]
        highlights.append((clean_text(title).rstrip(":"), summarize(introduction)))

    sections = []
    if highlights:
        sections.append(("", highlights))

    for title, text in ACCORDION.findall(other_changes):
        items = [("", summarize(item)) for item in BULLET.split(text)[1:] if item.strip()]
        if items:
            sections.append((clean_text(title), items))
    return sections


def render_digest(sections, *, markdown=False):
    groups = []
    for heading, items in sections:
        lines = []
        if heading:
            lines.append(f"**{escape(heading, quote=False)}**\n" if markdown else heading)
        for title, summary in items:
            description = escape(summary, quote=False) if markdown else summary
            if title:
                label = escape(title, quote=False) if markdown else title
                if summary:
                    label += ":"
                if markdown:
                    label = f"**{label}**"
                description = f"{label} {description}".rstrip()
            lines.append(f"- {description}" if markdown else f"• {description}")
        groups.append("\n".join(lines))
    return "\n\n".join(groups)


def rich_text_section(*elements):
    return {"type": "rich_text_section", "elements": list(elements)}


def rich_text_item(title, summary):
    elements = []
    if title:
        label = f"{title}:" if summary else title
        elements.append({"type": "text", "text": label, "style": {"bold": True}})
    if summary:
        text = f" {summary}" if title else summary
        elements.append({"type": "text", "text": text})
    return rich_text_section(*elements)


def incoming_webhook_payload(title, sections, changelog_url, preview):
    blocks = [{"type": "header", "text": {"type": "plain_text", "text": title}}]
    for heading, items in sections:
        elements = [rich_text_item(heading, "")] if heading else []
        elements.append({
            "type": "rich_text_list",
            "style": "bullet",
            "elements": [rich_text_item(name, summary) for name, summary in items],
        })
        blocks.append({"type": "rich_text", "elements": elements})

    blocks.append({
        "type": "rich_text",
        "elements": [rich_text_section({
            "type": "link", "text": LINK_LABEL, "url": changelog_url,
            "style": {"bold": True},
        })],
    })
    return {"text": preview, "blocks": blocks, "unfurl_links": False, "unfurl_media": False}


def wait_until_published(anchor):
    deadline = time.monotonic() + 240
    print(f"Waiting for the public changelog entry #{anchor}.", flush=True)
    while time.monotonic() < deadline:
        try:
            request = Request(CHANGELOG_URL, headers={"Cache-Control": "no-cache"})
            with urlopen(request, timeout=10) as response:
                if f'id="{anchor}"'.encode() in response.read():
                    return
        except (URLError, TimeoutError):
            pass
        time.sleep(15)
    raise SystemExit("The changelog entry did not go live within four minutes.")


def send_to_slack(workflow_payload, incoming_payload, anchor):
    webhook = os.environ.get("SLACK_CHANGELOG_WORKFLOW_HOOK", "")
    target = urlsplit(webhook)
    if target.scheme != "https" or target.netloc != "hooks.slack.com":
        raise SystemExit("Set SLACK_CHANGELOG_WORKFLOW_HOOK to the Slack webhook URL.")
    if target.path.startswith("/services/"):
        payload = incoming_payload
    elif target.path.startswith("/triggers/"):
        payload = workflow_payload
    else:
        raise SystemExit("Use a Slack Incoming Webhook or Workflow Builder trigger URL.")

    wait_until_published(anchor)
    request = Request(
        webhook,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(request, timeout=15) as response:
            print(f"Slack accepted the changelog request (HTTP {response.status}).")
    except HTTPError as error:
        raise SystemExit(f"Slack rejected the changelog request (HTTP {error.code}).")
    except (URLError, TimeoutError):
        raise SystemExit("Could not confirm whether Slack accepted the changelog request.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--previous-ref")
    parser.add_argument("--post", action="store_true")
    args = parser.parse_args()

    source = Path(CHANGELOG_FILE).read_text(encoding="utf-8")
    latest = UPDATE.search(source)
    if latest is None:
        raise SystemExit("No dated update found in the changelog.")

    release_date, body = latest.groups()
    if args.previous_ref:
        previous = subprocess.check_output(
            ["git", "show", f"{args.previous_ref}:{CHANGELOG_FILE}"], text=True
        )
        if any(entry[1] == release_date for entry in UPDATE.finditer(previous)):
            print("The latest dated entry was already in the changelog. Skipping.")
            return

    anchor = re.sub(r"[^a-z0-9]+", "-", release_date.lower()).strip("-")
    sections = digest_sections(body)
    if not sections:
        raise SystemExit("The latest changelog entry is empty.")

    display_date = re.sub(r"(\d)(?:st|nd|rd|th) (\d{4})$", r"\1, \2", release_date)
    title = f"What we shipped last week · {display_date}"
    changelog_url = f"{CHANGELOG_URL}#{anchor}"
    digest = render_digest(sections)
    preview = f"{title}\n\n{digest}\n\n{LINK_LABEL}: {changelog_url}"
    print(preview)
    if summary_path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(summary_path, "a", encoding="utf-8") as summary:
            markdown_digest = render_digest(sections, markdown=True)
            summary.write(
                f"### {escape(title)}\n\n{markdown_digest}\n\n"
                f"**[{LINK_LABEL}]({changelog_url})**\n"
            )

    if args.post:
        workflow_payload = {
            "release_date": display_date,
            "digest": digest,
            "changelog_url": changelog_url,
        }
        incoming_payload = incoming_webhook_payload(title, sections, changelog_url, preview)
        send_to_slack(workflow_payload, incoming_payload, anchor)


if __name__ == "__main__":
    main()
