# ruff: noqa: E501
"""Notifications dans l'application, limitées aux personnes qui voient le projet."""

from __future__ import annotations

import logging

from app.jobs.context import JobContext

log = logging.getLogger("yomireport.notifications")


def project_audience(ctx: JobContext, project_id: str) -> list[str]:
    """Membres ayant accès au projet : tous s'il est ouvert, sinon créateur, invités et administrateurs."""
    org = {"organization_id": f"eq.{ctx.organization_id}"}
    project = ctx.supa.select_one("projects", {"id": f"eq.{project_id}", **org})
    if not project:
        return []
    members = ctx.supa.select("memberships", {"select": "user_id,role", **org})
    if project.get("visibility") != "prive":
        return [m["user_id"] for m in members]
    invited = {m["user_id"] for m in ctx.supa.select("project_members", {"select": "user_id", "project_id": f"eq.{project_id}", **org})}
    return [m["user_id"] for m in members if m["role"] == "org_admin" or m["user_id"] in invited or m["user_id"] == project.get("created_by")]


def notify(ctx: JobContext, project_id: str, kind: str, title: str, body: str | None, href: str, only: str | None = None) -> int:
    """Prévient l'équipe du projet (ou une seule personne). Ne fait jamais échouer le traitement."""
    try:
        users = [u for u in project_audience(ctx, project_id) if only is None or u == only]
        if users:
            ctx.supa.insert(
                "notifications",
                [
                    {
                        "organization_id": ctx.organization_id,
                        "user_id": u,
                        "project_id": project_id,
                        "kind": kind,
                        "title": title[:200],
                        "body": (body or "")[:1000] or None,
                        "href": href,
                    }
                    for u in users
                ],
                returning=False,
            )
        return len(users)
    except Exception as exc:
        log.warning("Notification non envoyée : %s", exc)
        return 0
