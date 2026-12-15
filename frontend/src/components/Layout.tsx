import { useQuery } from "@tanstack/react-query";
import { Menu } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { api } from "../api.ts";
import { fmtWhen } from "../format.ts";
import { useAction, useLiveUpdates, useUser } from "../hooks.ts";
import type { Notice } from "../types.ts";
import { Empty, Icon } from "./ui.tsx";

function Bell() {
    const [open, setOpen] = useState(false);
    const root = useRef<HTMLDivElement>(null);
    const location = useLocation();
    const { data } = useQuery({ queryKey: ["notifications"], queryFn: () => api.get<{ unread: number; items: Notice[] }>("/notifications"), refetchInterval: 120_000 });
    const markRead = useAction(() => api.post("/notifications/read", {}), [["notifications"]]);

    useEffect(() => setOpen(false), [location]);
    useEffect(() => {
        if (!open) return;
        const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
        document.addEventListener("pointerdown", close);
        return () => document.removeEventListener("pointerdown", close);
    }, [open]);

    const unread = data?.unread ?? 0;
    return (
        <div ref={root} style={{ position: "relative" }}>
            <button className="campana" type="button" aria-label={unread ? `Avisos: ${unread} sin leer` : "Avisos"} aria-expanded={open} onClick={() => { setOpen(!open); if (!open && unread) markRead.mutate(undefined); }}>
                <Icon name="campana" />
                {unread > 0 && <span className="globo">{unread > 99 ? "99+" : unread}</span>}
            </button>
            {open && (
                <div className="avisos">
                    {!data?.items.length && <Empty title="Sin avisos">Aquí verás avisos como la desconexión de WhatsApp.</Empty>}
                    {data?.items.map((notice) => (
                        <Link key={notice.id} to={notice.link || "/"} className={notice.read ? "" : "nuevo"}>
                            <strong>{notice.title}</strong>
                            {notice.body && <div className="chico corta">{notice.body}</div>}
                            <div className="chico suave">{fmtWhen(notice.createdAt)}</div>
                        </Link>
                    ))}
                </div>
            )}
        </div>
    );
}

export function Layout() {
    const user = useUser();
    useLiveUpdates();
    const { data: info } = useQuery({ queryKey: ["solicitudes", "info"], queryFn: () => api.get<{ demo: boolean }>("/solicitudes/info"), staleTime: Infinity });
    // Barra lateral comprimida (sólo en pantallas anchas); se recuerda en este navegador.
    const [compact, setCompact] = useState(() => localStorage.getItem("barra-compacta") === "1");
    const toggleCompact = () => {
        setCompact(!compact);
        localStorage.setItem("barra-compacta", compact ? "0" : "1");
    };

    return (
        <div className={`app${compact ? " compacta" : ""}`}>
            <header className="encabezado">
                <button className="boton-menu oculto-movil" type="button" onClick={toggleCompact} aria-label={compact ? "Abrir menú lateral" : "Comprimir menú lateral"} aria-expanded={!compact} title={compact ? "Abrir menú" : "Comprimir menú"}>
                    <Menu aria-hidden="true" />
                </button>
                <span className="area-actual"><span className="insignia todas"><Icon name="atencion" /></span><span className="nombre">Atención ciudadana</span></span>
                {info?.demo && <span className="demo oculto-chico">Demostración</span>}
                <span className="crece" />
                <span className="quien oculto-movil">{user.name}{user.title ? `, ${user.title}` : ""}</span>
                <Bell />
            </header>
            <nav className="nav" aria-label="Secciones">
                <NavLink to="/atencion" title="Tablero"><Icon name="indicadores" /><span>Tablero</span></NavLink>
                {user.isSuperAdmin && <NavLink to="/whatsapp" title="WhatsApp"><Icon name="whatsapp" /><span>WhatsApp</span></NavLink>}
                {user.isSuperAdmin && <NavLink to="/usuarios" title="Usuarios"><Icon name="usuarios" /><span>Usuarios</span></NavLink>}
                <NavLink to="/cuenta" className="pie" title="Mi cuenta"><Icon name="cuenta" /><span>Mi cuenta</span></NavLink>
                <NavLink to="/cuenta" className="solo-movil"><Icon name="cuenta" /><span>Cuenta</span></NavLink>
            </nav>
            <main className="contenido"><Outlet /></main>
        </div>
    );
}
