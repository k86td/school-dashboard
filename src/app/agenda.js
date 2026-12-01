// Accès à l'agenda Google « SchoolDashboard » via le connecteur Google Calendar (capacité mcp).
import { isoLocal } from "./dates.js";
import { normalizeEvent } from "./model.js";
import { replaceTag, formatTag } from "./tag.js";

export const SERVER = "Google Calendar";
export const NOM_AGENDA = "SchoolDashboard";

// colorId Google par type, pour que l'agenda reste lisible hors du dashboard.
export const COLOR_ID = { examen: "11", remise: "5", labo: "2", etude: "6", tp: "9" };

/** Message lisible par code d'erreur du connecteur. */
export function messageErreur(e) {
  switch (e?.code) {
    case "server_not_connected":
    case "server_not_found":
      return "Le connecteur Google Calendar n'est pas ajouté. Ajoute-le dans claude.ai, Réglages → Connecteurs.";
    case "needs_reauth":
      return "La connexion à Google Calendar a expiré. Reconnecte-la dans claude.ai, Réglages → Connecteurs.";
    case "selection_required":
      return "Plusieurs connecteurs Google Calendar existent : choisis-en un dans l'invite de claude.ai.";
    case "not_in_manifest":
    case "approval_required":
    case "consent_required":
      return "L'accès à Google Calendar n'est pas autorisé pour cette page.";
    case "blocked_by_policy":
      return "Ton organisation bloque cet outil de Google Calendar.";
    case "not_granted":
    case "capability_disabled":
    case "capability_removed":
      return "Les connecteurs ne sont pas disponibles dans cette vue.";
    case "server_unavailable":
      return "Google Calendar ne répond pas pour le moment. Réessaie dans un instant.";
    case "tool_error":
      return `Google Calendar a refusé l'opération : ${e.message || ""}`;
    default:
      return `Erreur de l'agenda : ${e?.message || e?.code || "inconnue"}`;
  }
}

export const estRefus = (e) =>
  ["needs_reauth", "server_not_connected", "blocked_by_policy", "approval_required", "not_in_manifest", "consent_required", "selection_required"].includes(e?.code);

export class Agenda {
  constructor(mcp) {
    this.mcp = mcp;
    this.calendarId = null;
  }

  /** Retrouve l'id de l'agenda par son nom exact. */
  async trouver() {
    if (this.calendarId) return this.calendarId;
    let pageToken;
    for (let i = 0; i < 5; i++) {
      const res = await this.mcp.callTool(SERVER, "list_calendars", pageToken ? { pageSize: 250, pageToken } : { pageSize: 250 }, { cache: { staleTime: 86400000, gcTime: 604800000 } });
      const p = res.payload || {};
      const cal = (p.calendars || []).find((c) => c.summary === NOM_AGENDA);
      if (cal) return (this.calendarId = cal.id);
      if (!p.nextPageToken) break;
      pageToken = p.nextPageToken;
    }
    const err = new Error(`Aucun agenda nommé « ${NOM_AGENDA} ».`);
    err.code = "no_calendar";
    throw err;
  }

  input(debut, fin) {
    return { calendarId: this.calendarId, startTime: isoLocal(debut), endTime: isoLocal(fin), orderBy: "startTime", pageSize: 250 };
  }

  /**
   * Garde à jour les événements d'une plage. handler({events, storedAt}) ou handler({error}).
   * Retourne une fonction pour arrêter.
   */
  watch(debut, fin, handler) {
    const input = this.input(debut, fin);
    let stop = false;
    const unsub = this.mcp.watchTool(
      SERVER,
      "list_events",
      input,
      async (ev) => {
        if (stop) return;
        if (ev.type === "error") return handler({ error: ev.error });
        let p = ev.result.payload || {};
        let items = [...(p.events || [])];
        // Pages suivantes, rares (plus de 250 événements dans la plage).
        for (let i = 0; p.nextPageToken && i < 4; i++) {
          try {
            p = (await this.mcp.callTool(SERVER, "list_events", { ...input, pageToken: p.nextPageToken })).payload || {};
            items = items.concat(p.events || []);
          } catch { break; }
        }
        if (stop) return;
        handler({ events: items.filter((e) => e.status !== "cancelled" && e.start).map(normalizeEvent), storedAt: ev.result.cache?.storedAt || Date.now(), revalidating: !!ev.result.cache?.revalidating });
      },
      { cache: { staleTime: 60000, gcTime: 86400000 }, refetchInterval: 300000 },
    );
    return () => { stop = true; unsub(); };
  }

  async rafraichir() {
    try { await this.mcp.invalidate(SERVER, "list_events"); } catch { /* rien en cache */ }
  }

  /** Réécrit seulement la ligne [sd] de la description. */
  async majBalise(ev, tag) {
    await this.mcp.callTool(SERVER, "update_event", {
      calendarId: this.calendarId,
      eventId: ev.id,
      description: replaceTag(ev.description, tag),
      notificationLevel: "NONE",
    });
    await this.rafraichir();
  }

  async modifier(eventId, { titre, debut, fin, allDay, lieu, description }) {
    const input = { calendarId: this.calendarId, eventId, summary: titre, startTime: isoLocal(debut), endTime: isoLocal(fin), notificationLevel: "NONE" };
    input.allDay = !!allDay;
    if (lieu !== undefined) input.location = lieu;
    if (description !== undefined) input.description = description;
    await this.mcp.callTool(SERVER, "update_event", input);
    await this.rafraichir();
  }

  /** Mise à jour partielle : seuls les champs fournis changent. */
  async majEvenement(ev, { titre, debut, fin, allDay, lieu, description, type }) {
    const input = { calendarId: this.calendarId, eventId: ev.id, notificationLevel: "NONE" };
    if (titre !== undefined) input.summary = titre;
    if (debut && fin) { input.startTime = isoLocal(debut); input.endTime = isoLocal(fin); input.allDay = !!allDay; }
    if (lieu !== undefined) input.location = lieu;
    if (description !== undefined) input.description = description;
    if (type && COLOR_ID[type]) input.colorId = COLOR_ID[type];
    await this.mcp.callTool(SERVER, "update_event", input);
  }

  async retirer(ev) {
    await this.mcp.callTool(SERVER, "delete_event", { calendarId: this.calendarId, eventId: ev.id, notificationLevel: "NONE" });
  }

  async creer({ titre, tag, note, debut, fin, allDay, lieu }) {
    const input = {
      calendarId: this.calendarId,
      summary: titre,
      description: note ? `${formatTag(tag)}\n----\n${note}` : formatTag(tag),
      startTime: isoLocal(debut),
      endTime: isoLocal(fin),
      colorId: COLOR_ID[tag.type],
      notificationLevel: "NONE",
    };
    if (allDay) input.allDay = true;
    if (lieu) input.location = lieu;
    const res = await this.mcp.callTool(SERVER, "create_event", input);
    await this.rafraichir();
    return res.payload || {};
  }
}
