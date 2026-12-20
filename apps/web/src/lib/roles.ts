/** Rôles et libellés partagés navigateur / serveur. */
export type Role = "org_admin" | "analyst" | "viewer"

export const ROLE_LABELS: Record<Role, string> = {
  org_admin: "Administrateur",
  analyst: "Analyste",
  viewer: "Lecteur",
}

export function canEdit(role: Role | null | undefined): boolean {
  return role === "org_admin" || role === "analyst"
}
