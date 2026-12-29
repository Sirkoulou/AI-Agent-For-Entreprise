"""Données d'exemple identiques au prototype (date de référence : dimanche 22/11/2026 08:00).
Usage : python -m app.db.seed   (après python -m app.db.init)"""
import os
import sqlite3
from argon2 import PasswordHasher
from app.config import Settings, get_settings
from app.db.connection import get_connection

DB: str | None = None
NOW = "2026-11-22T08:00:00Z"
PW = PasswordHasher().hash("ChangeMe!12345")   # mot de passe des comptes d'exemple


def seed(settings: Settings | None = None) -> None:
    s = settings or get_settings()
    if DB:
        db = sqlite3.connect(DB)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
    else:
        db = get_connection()
    q = db.execute

    # 1. Rôles
    roles = [
        ("Stagiaire", 1, 0, 0),
        ("Administrateur", 1, 1, 1),
        ("Équipe technique", 0, 0, 1),
        ("Équipe commerciale", 0, 0, 0),
    ]
    for n, b, a, c in roles:
        q("INSERT OR IGNORE INTO roles(name,is_base,is_admin,can_manage_calendar) VALUES (?,?,?,?)", (n, b, a, c))
    rid = {n: i for i, n in q("SELECT id, name FROM roles")}

    # 2. Dossiers de connaissances
    folders = ["Présentation de l'entreprise", "Procédures", "Catalogue des prestations", "Archives"]
    for f in folders:
        q("INSERT OR IGNORE INTO knowledge_folders(name) VALUES (?)", (f,))
    fid = {n: i for i, n in q("SELECT id, name FROM knowledge_folders")}

    # 3. Accès aux dossiers par rôle
    q("DELETE FROM role_folders")
    access = {
        "Stagiaire": [folders[0], folders[1]],
        "Équipe technique": [folders[0], folders[1]],
        "Équipe commerciale": [folders[0], folders[2]],
    }
    for r, fs in access.items():
        for f in fs:
            q("INSERT OR IGNORE INTO role_folders VALUES (?,?)", (rid[r], fid[f]))

    # 4. Documents de démonstration
    q("DELETE FROM documents")
    docs = [
        (0, "Histoire et valeurs", "pdf", "indexed"),
        (0, "Guide d'organisation interne", "pdf", "indexed"),
        (0, "Manuel d'accueil", "docx", "indexing"),
        (1, "Règles de sécurité", "docx", "indexed"),
        (1, "Procédure de conformité", "pdf", "indexed"),
        (2, "Catalogue 2026", "pdf", "indexed"),
    ]
    for fi, t, src, st in docs:
        q(
            "INSERT INTO documents(folder_id,title,file_path,source_type,indexing_status) VALUES (?,?,?,?,?)",
            (fid[folders[fi]], t, f"uploads/kb/{t.replace(' ', '_')}.{src}", src, st),
        )

    # 5. Utilisateurs de référence
    users = [
        # (nom, e-mail, rôle, statut, valid_until, deactivated_at, deleted_at, purge_at)
        ("Admin AI-Entreprise", "admin@entreprise.com", "Administrateur", "approved", None, None, None, None),
        ("Ida Ngono", "i.ngono@entreprise.com", "Administrateur", "approved", None, None, None, None),
        ("Nadia Kouam", "n.kouam@entreprise.com", "Équipe technique", "approved", None, None, None, None),
        ("Paul Essomba", "p.essomba@entreprise.com", "Équipe technique", "approved", None, None, None, None),
        ("Yvan Tchoua", "y.tchoua@entreprise.com", "Équipe technique", "approved", None, None, None, None),
        ("Sandra Bile", "s.bile@entreprise.com", "Équipe technique", "approved", None, None, None, None),
        ("Awa Mbarga", "a.mbarga@entreprise.com", "Stagiaire", "approved", "2026-11-29T23:59:59Z", None, None, None),
        ("Karim Bello", "k.bello@entreprise.com", "Stagiaire", "approved", "2027-02-20T23:59:59Z", None, None, None),
        ("Lea Mvondo", "l.mvondo@entreprise.com", "Stagiaire", "approved", "2026-11-21T15:00:00Z", "2026-11-21T15:00:00Z", None, None),
        ("Joel Fotso", "j.fotso@entreprise.com", "Stagiaire", "approved", "2026-11-20T20:00:00Z", "2026-11-20T20:00:00Z", None, None),
        ("Fatou Ndiaye", "f.ndiaye@entreprise.com", "Stagiaire", "approved", "2026-11-17T10:00:00Z", "2026-11-17T10:00:00Z", None, None),
        ("Samuel Eto", "s.eto@entreprise.com", "Stagiaire", "approved", "2026-12-20T00:00:00Z", None, "2026-11-20T10:00:00Z", "2026-12-20T10:00:00Z"),
        ("Mireille Tchamba", "m.tchamba@entreprise.com", None, "pending", None, None, None, None),
        ("Brice Ondoua", "b.ondoua@entreprise.com", None, "pending", None, None, None, None),
        ("Chantal Nkoulou", "c.nkoulou@entreprise.com", None, "pending", None, None, None, None),
    ]
    for n, e, r, st, vu, da, de, pu in users:
        existing = q("SELECT id FROM users WHERE email=?", (e,)).fetchone()
        if existing:
            q(
                "UPDATE users SET full_name=?, approval_status=?, role_id=?, valid_until=?, deactivated_at=?, deleted_at=?, purge_at=? WHERE email=?",
                (n, st, rid.get(r), vu, da, de, pu, e),
            )
        else:
            q(
                "INSERT INTO users(full_name,email,password_hash,approval_status,role_id,valid_until,deactivated_at,deleted_at,purge_at) VALUES (?,?,?,?,?,?,?,?,?)",
                (n, e, PW, st, rid.get(r), vu, da, de, pu),
            )

    uid = {n: i for i, n in q("SELECT id, full_name FROM users")}

    # 6. Politique de comptes et configuration LLM
    q(
        "INSERT OR REPLACE INTO account_policy(id,validity_value,validity_unit,auto_deactivate,reactivation_window_hours) VALUES (1,?,?,1,?)",
        (s.account_validity_value, s.account_validity_unit, s.reactivation_window_hours),
    )
    q(
        "INSERT OR REPLACE INTO llm_config(id,model_name,temperature,top_p,repeat_penalty,max_tokens,confidence_threshold) VALUES (1,?,?,?,?,?,?)",
        (s.ollama_model, s.llm_temperature, s.llm_top_p, s.llm_repeat_penalty, s.llm_max_tokens, s.rag_confidence_threshold),
    )

    # 7. FAQ
    faq = [
        "Quelle est l'histoire de cette entreprise ?",
        "Quels sont ses différents départements ?",
        "Quels services propose-t-elle ?",
        "Comment fonctionne son département informatique ?",
        "Quelles sont les procédures à respecter ?",
        "Quels outils sont utilisés par les collaborateurs ?",
    ]
    q("DELETE FROM faq_questions")
    for i, t in enumerate(faq, 1):
        q("INSERT INTO faq_questions(position,text) VALUES (?,?)", (i, t))

    # 8. Demandes de réactivation
    q("DELETE FROM reactivation_requests")
    q(
        "INSERT INTO reactivation_requests(user_id,message,requested_at) VALUES (?,?,?)",
        (uid["Lea Mvondo"], "Stage prolongé jusqu'en mars", "2026-11-21T18:00:00Z"),
    )

    # 9. Questions sans réponse
    q("DELETE FROM unanswered_questions")
    for t, n, d, st in [
        ("Quel est le processus de remboursement des frais ?", 7, "2026-11-21", "to_document"),
        ("Comment poser des congés ?", 5, "2026-11-20", "to_document"),
        ("Qui contacter pour un problème de badge ?", 3, "2026-11-19", "to_document"),
        ("Quel est le montant de la prime de fin d'année ?", 2, "2026-11-18", "in_progress"),
    ]:
        q(
            "INSERT INTO unanswered_questions(question,occurrences,last_asked_at,status) VALUES (?,?,?,?)",
            (t, n, d + "T09:00:00Z", st),
        )

    # 10. Agenda et rappels
    q("DELETE FROM reminders")
    q("DELETE FROM event_participants")
    q("DELETE FROM events")
    q(
        "INSERT INTO events(id,organizer_id,title,description,starts_at,location) VALUES (1,?,?,?,?,?)",
        (uid["Nadia Kouam"], "Point d'intégration", "Présentation de l'équipe et des outils pour les nouveaux stagiaires.", "2026-11-23T09:00:00Z", "[Salle ou lien visio]"),
    )
    q(
        "INSERT INTO events(id,organizer_id,title,description,starts_at,location) VALUES (2,?,?,?,?,?)",
        (uid["Nadia Kouam"], "Revue de projet", "Point d'avancement des projets en cours.", "2026-11-24T14:00:00Z", "[Salle ou lien visio]"),
    )
    for e in (1, 2):
        for n in ("Awa Mbarga", "Karim Bello"):
            q("INSERT INTO event_participants(event_id,user_id) VALUES (?,?)", (e, uid[n]))
        q("INSERT INTO reminders(event_id,user_id,offset_minutes,kind) VALUES (?,NULL,60,'global')", (e,))
    q("INSERT INTO reminders(event_id,user_id,offset_minutes,kind) VALUES (1,?,1440,'personal')", (uid["Nadia Kouam"],))

    # 11. Conversations et notifications
    q("DELETE FROM notifications")
    q("DELETE FROM messages")
    q("DELETE FROM conversation_context")
    q("DELETE FROM conversations")
    conv = [
        ("Histoire et valeurs", 0),
        ("Règles de sécurité", 1),
        ("Outils des équipes", 0),
        ("Catalogue des prestations", 0),
    ]
    for t, ro in conv:
        q("INSERT INTO conversations(user_id,title,is_read_only) VALUES (?,?,?)", (uid["Awa Mbarga"], t, ro))

    for u, ty, title, body in [
        ("Awa Mbarga", "invitation", "Ajout à un événement", "Nadia Kouam vous a ajouté à Point d'intégration, lundi 23 novembre à 09:00."),
        ("Awa Mbarga", "expiry", "Votre accès expire dans 7 jours", "Votre accès stagiaire prend fin le 29/11/2026."),
        ("Nadia Kouam", "reminder", "Rappel : Point d'intégration", "Commence dans 1 heure."),
        ("Nadia Kouam", "reminder", "Rappel personnel : Point d'intégration", "Demain à 09:00."),
    ]:
        q("INSERT INTO notifications(user_id,type,title,body,created_at) VALUES (?,?,?,?,?)", (uid[u], ty, title, body, NOW))

    admins = [
        row[0]
        for row in q(
            """
            SELECT u.id FROM users u
            JOIN roles r ON r.id = u.role_id
            WHERE r.is_admin = 1 AND u.approval_status = 'approved' AND u.deleted_at IS NULL
            """
        ).fetchall()
    ]
    for admin_id in admins:
        for ty, title, body, target in [
            ("registration", "3 nouvelles demandes d'inscription", "Mireille Tchamba, Brice Ondoua et Chantal Nkoulou attendent votre validation.", "/admin/inscriptions"),
            ("reactivation", "Demande de réactivation", "Lea Mvondo demande la réactivation de son compte.", "/admin/reactivations"),
            ("indexing", "Indexation terminée", "Le document « Manuel d'accueil » est disponible dans la base de connaissance.", None),
        ]:
            if target:
                q("INSERT INTO notifications(user_id,type,title,body,target,created_at) VALUES (?,?,?,?,?,?)", (admin_id, ty, title, body, target, NOW))
            else:
                q("INSERT INTO notifications(user_id,type,title,body,created_at) VALUES (?,?,?,?,?)", (admin_id, ty, title, body, NOW))

    db.commit()
    db.close()
    print("seed ok")


def main() -> None:
    seed()


if __name__ == "__main__":
    main()
