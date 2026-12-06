---
name: push-gh
description: Safely publish the current repository changes to GitHub by validating, committing, pushing, creating a release, and updating an associated pull request.
---

# Publish updates to GitHub

Use this skill when asked to publish the current work.

1. Inspect the branch, upstream, worktree, and full diff. Identify which changes belong to this task; preserve unrelated or pre-existing changes and never stage secrets or local-only files.
2. Run the relevant tests and build. If they fail, stop and report the failure rather than publishing an unverified change.
3. Check the latest GitHub releases and version tags before choosing a release version. If neither exists, start at `v0.00`. Otherwise increment the established version format (for example, `v0.00` to `v0.01`). Never overwrite or move an existing tag or release; ask if the next version is ambiguous.
4. Commit only the intended changes with a descriptive message. Include the required Copilot co-author trailer. Push the current branch to its configured remote; never force-push.
5. Create a new tag and GitHub release for the selected version, with notes summarizing the actual changes and validation. Do not publish a release if the commit or push failed.
6. If a pull request is associated with the branch, update its description if needed and add a concise comment describing the changes and checks. If there is no pull request, do not invent a comment target; report that no PR was available.

Report the commit, pushed branch, release version, and PR link or lack of one.
