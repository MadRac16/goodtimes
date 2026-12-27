// API Worker. Endpoints (/api/edition, /api/places, /status) arrive in later tasks.
export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/health") {
      return Response.json({ ok: true });
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  },
};
