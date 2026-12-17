"""One-off blog archive import. Dry-run unless --dev or --prod is given."""
import argparse
import datetime
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess


# Reviewed by GitHub comment ID. These adverts stay on GitHub.
ADVERTS = {
    1535850795, 1535850836, 1536928150, 1536934005, 1536934527, 1536987204,
    1537037553, 1537079717, 1537079722, 1537079725, 1537079730, 1537079731,
    1537079733, 1537079735, 1537079738, 1537079742, 1537079753, 1537079762,
    1537079770, 1537079772, 1537079774, 1537079776, 1537079779, 1537079783,
    1537079789, 1537079792, 1537079795, 1537079802, 1537079806, 1537079808,
    1537079809, 1537079813, 1537079816, 1537152330, 1537216788, 1537219867,
    1537222879, 1537222881, 1537222883,
}


class DisqusText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.text = ""

    def handle_starttag(self, tag, attrs):
        if tag in ("br", "p", "li", "div", "pre"):
            self.text += "\n"

    def handle_data(self, data):
        self.text += data


def fetch_pages(endpoint):
    raw = subprocess.check_output([
        "gh", "api", "--paginate", "--slurp",
        "repos/mikecann/mikecann.blog/issues" + endpoint,
    ])
    return [entry for page in json.loads(raw) for entry in page]


def convert_comment(slug, issue, comment):
    text = (comment["body"] or "").strip()
    name = (comment.get("user") or {}).get("login", "Deleted user")
    date = comment["created_at"]
    # Only Mike's migration, never a reader pasting the same markup.
    match = re.match(r"^>imported Disqus comment by '(.*)' @(.*)_\s*", text)
    if match and name == "mikecann" and date.startswith("2023-05-"):
        name = match[1].strip() or "Anonymous"
        date = match[2].replace(" ", "T") + "Z"
        parser = DisqusText()
        parser.feed(text[match.end():])
        parser.close()
        text = parser.text.strip()
    return dict(slug=slug, issue=issue, githubCommentId=str(comment["id"]),
                name=name, body=text, postedAt=int(datetime.datetime.fromisoformat(
                    date.replace("Z", "+00:00")).timestamp() * 1000))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    target = parser.add_mutually_exclusive_group()
    target.add_argument("--dev", action="store_true")
    target.add_argument("--prod", action="store_true")
    args = parser.parse_args()
    posts = json.loads(Path(__file__).with_name("posts.json").read_text())
    slugs = {issue: slug for slug, issues in posts.items() for issue in issues}
    if len(slugs) != sum(map(len, posts.values())):
        raise ValueError("A GitHub issue is assigned to more than one post")
    issues = {i["number"] for i in fetch_pages("?state=all&per_page=100") if "pull_request" not in i}
    others = {12, 24}  # Photos and About, which were never posts.
    if issues != set(slugs) | others:
        raise ValueError(f"Review changed issues before import: {issues ^ (set(slugs) | others)}")
    rows = []
    empty = ads = 0
    for comment in fetch_pages("/comments?per_page=100"):
        issue = int(comment["issue_url"].split("/")[-1])
        if issue not in slugs:
            continue
        if comment["id"] in ADVERTS:
            ads += 1
            continue
        row = convert_comment(slugs[issue], issue, comment)
        if not row["body"]:
            empty += 1
            continue
        if row["body"].startswith(">imported Disqus"):
            raise ValueError("Check the original author of " + row["githubCommentId"])
        rows.append(row)
    print(f"{len(rows)} comments on {len({r['slug'] for r in rows})} posts, {ads} adverts and {empty} comments without text skipped.")
    if not (args.dev or args.prod):
        return
    added = 0
    for i in range(0, len(rows), 25):
        command = ["bunx", "convex", "run"]
        if args.prod:
            command.append("--prod")
        command += ["comments:importComments", json.dumps({"rows": rows[i:i + 25]})]
        added += int(subprocess.check_output(command))
    print(f"Added {added} comments.")


if __name__ == "__main__":
    main()
