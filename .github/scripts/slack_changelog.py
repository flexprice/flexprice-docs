import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen


CHANGELOG_FILE = "docs/changelog.mdx"
DOCS_URL = "https://docs.flexprice.io"
CHANGELOG_URL = f"{DOCS_URL}/{CHANGELOG_FILE.removesuffix('.mdx')}"
UPDATE = re.compile(r'<Update\b[^>]*\blabel="([^"]+)"[^>]*>(.*?)</Update>', re.S)
MARKDOWN_LINK = re.compile(r'\[([^\]]+)\]\(([^\s)]+)\)')
SENTENCE_END = re.compile(r"(?<=[.!?])(?<!e\.g\.)(?<!i\.e\.)\s+(?=[A-Z][a-z])")


def render_card(match):
    attributes = dict(re.findall(r'(href|title)="([^"]+)"', match[1]))
    if "href" not in attributes:
        return ""
    title = attributes.get("title", "Documentation")
    return f"{title} · {urljoin(DOCS_URL, attributes['href'])}"


def summarize_line(line):
    links = MARKDOWN_LINK.findall(line)
    text = MARKDOWN_LINK.sub(r"\1", line).replace("**", "").replace("`", "").strip()
    summary = SENTENCE_END.split(text, maxsplit=1)[0]
    for label, target in links:
        url = urljoin(DOCS_URL, target)
        summary += f" · {label} — {url}"
    return summary


def render_digest(body):
    body = re.sub(r"\{/\*.*?\*/\}|<Frame\b[^>]*>.*?</Frame>", "", body, flags=re.S)
    body = re.sub(r'<Card\b([^>]*?)/>', render_card, body, flags=re.S)
    body = re.sub(r'<Accordion title="([^"]+)">', r"\1", body)
    body = re.sub(r"</?AccordionGroup>|</Accordion>|<br\s*/?>", "", body)
    body = re.sub(r"^\s*#{2,6}[ \t]+", "\n", body, flags=re.M)
    body = re.sub(r"^[ \t]*[*-][ \t]+", "• ", body, flags=re.M)
    lines = (summarize_line(line) for line in body.splitlines())
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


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


def send_to_slack(payload, anchor):
    webhook = os.environ.get("SLACK_CHANGELOG_WORKFLOW_HOOK", "")
    target = urlsplit(webhook)
    if target.scheme != "https" or target.netloc != "hooks.slack.com":
        raise SystemExit("Set SLACK_CHANGELOG_WORKFLOW_HOOK to the Slack workflow webhook.")
    if not target.path.startswith("/triggers/"):
        raise SystemExit("Use the webhook URL from Slack Workflow Builder.")

    wait_until_published(anchor)
    request = Request(
        webhook,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(request, timeout=15) as response:
            print(f"Slack accepted the workflow trigger (HTTP {response.status}).")
    except HTTPError as error:
        raise SystemExit(f"Slack rejected the workflow trigger (HTTP {error.code}).")
    except (URLError, TimeoutError):
        raise SystemExit("Could not confirm whether Slack accepted the workflow trigger.")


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
    digest = render_digest(body)
    if not digest:
        raise SystemExit("The latest changelog entry is empty.")

    payload = {
        "release_date": release_date,
        "digest": digest,
        "changelog_url": f"{CHANGELOG_URL}#{anchor}",
    }
    preview = (
        f"What we shipped last week · {release_date}\n\n"
        f"{digest}\n\nRead the full changelog · {payload['changelog_url']}"
    )
    print(preview)
    if summary_path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(summary_path, "a", encoding="utf-8") as summary:
            summary.write(f"### Slack announcement preview\n\n````text\n{preview}\n````\n")

    if args.post:
        send_to_slack(payload, anchor)


if __name__ == "__main__":
    main()
