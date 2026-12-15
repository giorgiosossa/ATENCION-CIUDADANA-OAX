import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
    BadgeAlert, Building2, CalendarDays, ClipboardList, Download, FileWarning, MapPin, MessageCircle, RefreshCw, Search, Send, Settings2, Tag, TrafficCone, UserRound, X,
    type LucideIcon,
} from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { api, query } from "../api.ts";
import { Empty, Loading, Modal, Segmented, toast } from "../components/ui.tsx";
import { addDays, fmtDateTime, fmtDay, fmtWhen, localDate, monthEnd, monthName, monthStart, plural } from "../format.ts";
import { useAction, useUser } from "../hooks.ts";
import type { QuantifiedGroup, Solicitud, SolicitudCount, SolicitudOptions, SolicitudStats } from "../types.ts";

/**
 * Atención ciudadana: las solicitudes que el equipo escribe en el grupo de
 * WhatsApp, contadas por mes, tipo de atención, municipio, persona y tema.
 * Todo filtro vive en la URL: un enlace copiado abre la misma vista.
 */

const NONE = "__none__";
const NOT_RECORDED = "(no se registró)";
const PAGE = 25;

type Period = "todo" | "mes" | "mes-pasado" | "90" | "anio" | "otro";
const PERIODS: { value: Period; label: string }[] = [
    { value: "todo", label: "Todo" },
    { value: "mes", label: "Este mes" },
    { value: "mes-pasado", label: "Mes pasado" },
    { value: "90", label: "90 días" },
    { value: "anio", label: "Este año" },
    { value: "otro", label: "Otro" },
];

function periodRange(period: Period, custom: { from: string; to: string }, today: string): { from?: string; to?: string } {
    switch (period) {
        case "mes": return { from: monthStart(today), to: today };
        case "mes-pasado": { const from = monthStart(today, -1); return { from, to: monthEnd(from) }; }
        case "90": return { from: addDays(today, -89), to: today };
        case "anio": return { from: `${today.slice(0, 4)}-01-01`, to: today };
        case "otro": return { from: custom.from || undefined, to: custom.to || undefined };
        default: return {};
    }
}

/** Filtros que se eligen tocando un renglón del tablero, con el texto que se muestra en la ficha. */
const FILTER_LABELS: Record<string, string> = {
    atencion: "Atención", semaforo: "Semáforo", estatus: "Estatus", municipio: "Municipio", cargo: "Cargo", tema: "Tema",
    persona: "Persona", telefono: "Teléfono", entregado: "Entregado por", capturista: "Registró", q: "Busca",
};

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const fmtPhone = (digits: string) => (digits.length === 10 ? `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}` : digits);

const Missing = () => <span className="no-registro">{NOT_RECORDED}</span>;
const show = (value: string | null | undefined) => (value ? value : <Missing />);

function SemaforoBadge({ value }: { value: string | null }) {
    if (!value) return <Missing />;
    const tone = value === "Urgente" ? "rojo" : value === "Normal" ? "verde" : "ambar";
    return <span className={`sello prioridad ${tone}`}>{value}</span>;
}

function EstatusBadge({ value }: { value: string | null }) {
    if (!value) return <Missing />;
    return <span className={`sello ${value === "Seguimiento" ? "ambar" : value === "Nueva solicitud" ? "" : "gris"}`}>{value}</span>;
}

// ---------- Piezas del tablero ----------

function Tile({ label, value, note, onClick, active }: { label: string; value: ReactNode; note: ReactNode; onClick?: () => void; active?: boolean }) {
    const content = (
        <>
            <span className="rotulo">{label}</span>
            <span className="numero">{value}</span>
            <span className="chico suave">{note}</span>
        </>
    );
    return onClick ? <button type="button" className={`cifra tocable${active ? " activa" : ""}`} onClick={onClick} aria-pressed={active}>{content}</button> : <div className="cifra">{content}</div>;
}

/** Barras horizontales; tocar un renglón filtra todo el tablero por ese valor. */
function Bars({ rows, onPick, selected, limit = 6, empty = "Sin datos en este periodo.", base }: { rows: SolicitudCount[]; onPick?: (value: string) => void; selected?: string | null; limit?: number; empty?: string; base?: number }) {
    const [all, setAll] = useState(false);
    if (rows.length === 0) return <p className="suave chico">{empty}</p>;
    const max = Math.max(1, ...rows.map((row) => row.total));
    // El porcentaje es sobre el total de solicitudes cuando los renglones no suman eso (p. ej. datos que faltan).
    const total = base ?? rows.reduce((sum, row) => sum + row.total, 0);
    const shown = all ? rows : rows.slice(0, limit);
    return (
        <>
            <ul className="comparadas sin-cambio barras-tocables">
                {shown.map((row) => {
                    const missing = row.value === NONE;
                    const body = (
                        <>
                            <span className={`nombre${missing ? " no-registro" : ""}`}>{row.name}</span>
                            <strong>{row.total} <span className="chico suave">{percent(row.total, total)}%</span></strong>
                            <span className={`riel${missing ? " faltante" : ""}`}><i style={{ width: `${(row.total / max) * 100}%` }} /></span>
                        </>
                    );
                    return (
                        <li key={row.value} className={selected === row.value ? "elegido" : ""}>
                            {onPick ? <button type="button" onClick={() => onPick(row.value)} title={`Ver sólo: ${row.name}`}>{body}</button> : body}
                        </li>
                    );
                })}
            </ul>
            {rows.length > limit && <button className="boton texto chico" type="button" onClick={() => setAll(!all)}>{all ? "Mostrar menos" : `Mostrar los ${rows.length}`}</button>}
        </>
    );
}

function Card({ icon: Glyph, title, note, children, wide }: { icon: LucideIcon; title: string; note?: string; children: ReactNode; wide?: boolean }) {
    return (
        <section className={`panel tarjeta-dato${wide ? " ancha" : ""}`}>
            <h2 className="fila"><Glyph className="icono-titulo" aria-hidden="true" />{title}</h2>
            {note && <p className="chico suave" style={{ margin: "-0.375rem 0 0.75rem" }}>{note}</p>}
            {children}
        </section>
    );
}

/** Columnas por mes, apiladas por estatus. */
function MonthChart({ rows }: { rows: SolicitudStats["byMonth"] }) {
    const max = Math.max(1, ...rows.map((row) => row.total));
    const current = localDate().slice(0, 7);
    return (
        <>
            <div className="leyenda">
                <span><i className="clave bien" style={{ background: "var(--chart)" }} />Nueva solicitud</span>
                <span><i className="clave bien" style={{ background: "var(--orange)" }} />Seguimiento</span>
                <span><i className="clave neutro" style={{ background: "var(--chart-rest)" }} />Sin estatus</span>
            </div>
            <ol className="meses-apilados">
                {rows.map((row) => {
                    const rest = row.total - row.nuevas - row.seguimientos;
                    const detail = `${capital(monthName(row.month))}: ${row.total} solicitudes (${row.nuevas} nuevas, ${row.seguimientos} seguimientos, ${rest} sin estatus, ${row.urgentes} urgentes)`;
                    return (
                        <li key={row.month} tabIndex={0} title={detail} aria-label={detail}>
                            <span className="valor">{row.total || ""}</span>
                            <span className="pila-barra" style={{ height: `${(row.total / max) * 100}%` }}>
                                {row.seguimientos > 0 && <i className="seg" style={{ flexGrow: row.seguimientos }} />}
                                {rest > 0 && <i className="resto" style={{ flexGrow: rest }} />}
                                {row.nuevas > 0 && <i className="nueva" style={{ flexGrow: row.nuevas }} />}
                            </span>
                            <span className={`mes${row.month === current ? " actual" : ""}`}>{monthName(row.month, true)}{row.month.endsWith("-01") ? ` ${row.month.slice(2, 4)}` : ""}</span>
                        </li>
                    );
                })}
            </ol>
            <details className="tabla-datos">
                <summary>Ver como tabla</summary>
                <table className="tabla">
                    <thead><tr><th>Mes</th><th className="num">Total</th><th className="num">Nuevas</th><th className="num">Seguimientos</th><th className="num">Urgentes</th></tr></thead>
                    <tbody>{rows.map((row) => <tr key={row.month}><td>{capital(monthName(row.month))} {row.month.slice(0, 4)}</td><td className="num">{row.total}</td><td className="num">{row.nuevas}</td><td className="num">{row.seguimientos}</td><td className="num">{row.urgentes}</td></tr>)}</tbody>
                </table>
            </details>
        </>
    );
}

const useInfo = () => useQuery({ queryKey: ["solicitudes", "info"], queryFn: () => api.get<{ demo: boolean }>("/solicitudes/info"), staleTime: Infinity });

// ---------- Elegir el grupo ----------

function GroupSettings({ onClose }: { onClose: () => void }) {
    const user = useUser();
    const { data: catalogs } = useInfo();
    const { data: groups } = useQuery({ queryKey: ["solicitudes", "groups"], queryFn: () => api.get<QuantifiedGroup[]>("/solicitudes/groups") });
    const [filter, setFilter] = useState("");
    const sync = useAction(() => api.post<{ found: number; added: number }>("/whatsapp/groups/sync"), [["solicitudes"], ["catalogs"]], (result) =>
        toast(`${plural(result.found, "grupo encontrado", "grupos encontrados")}, ${result.added} nuevos`));
    const change = useAction(({ id, quantify }: { id: number; quantify: boolean }) => api.patch(`/solicitudes/groups/${id}`, { quantify, only: true }), [["solicitudes"]]);
    const importing = useAction((id: number) => api.post<{ read: number; added: number; solicitudes: number }>(`/solicitudes/groups/${id}/import`), [["solicitudes"]], (result) =>
        toast(`Historial: ${result.read} mensajes leídos, ${result.added} nuevos, ${result.solicitudes} solicitudes`));
    const reparse = useAction((id: number) => api.post<{ messages: number; solicitudes: number }>(`/solicitudes/groups/${id}/reparse`), [["solicitudes"]], (result) =>
        toast(`Se releyeron ${result.messages} mensajes: ${result.solicitudes} solicitudes`));

    const shown = (groups ?? []).filter((group) => group.name.toLowerCase().includes(filter.toLowerCase()));
    const canEdit = user.isSuperAdmin;

    return (
        <Modal title="Grupo que se cuantifica" onClose={onClose} wide>
            <div className="pila">
                <p className="chico suave">
                    Se cuentan sólo los mensajes con la forma de una solicitud (tipo de atención y al menos dos datos como nombre, teléfono o tema). Los demás se guardan pero no aparecen en el tablero.
                    {catalogs?.demo ? " En la demostración el grupo “Atención Ciudadana” ya está elegido." : ""}
                </p>
                {canEdit && (
                    <div className="fila">
                        <button className="boton chico" type="button" disabled={sync.isPending} onClick={() => sync.mutate(undefined)}><RefreshCw aria-hidden="true" /> {sync.isPending ? "Buscando…" : "Traer mis grupos de WhatsApp"}</button>
                        <Link className="boton texto chico" to="/whatsapp">Conexión de WhatsApp</Link>
                    </div>
                )}
                {(groups?.length ?? 0) > 6 && <input className="entrada" type="search" placeholder="Buscar grupo" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Buscar grupo" />}
                {!groups ? <Loading /> : groups.length === 0 ? (
                    <Empty title="Todavía no hay grupos">Vincula el teléfono en la sección WhatsApp y pulsa “Traer mis grupos de WhatsApp”.</Empty>
                ) : (
                    <ul className="lista panel plano grupos-cuantificar">
                        {shown.map((group) => (
                            <li key={group.id} className={group.quantify ? "elegido" : ""}>
                                <div className="fila entre">
                                    <div>
                                        <strong>{group.name}</strong>
                                        <div className="chico suave">
                                            {group.quantify ? `${plural(group.messages, "mensaje", "mensajes")}, ${plural(group.solicitudes, "solicitud", "solicitudes")}${group.lastAt ? `; último ${fmtWhen(group.lastAt)}` : ""}` : "No se cuantifica"}
                                        </div>
                                    </div>
                                    {canEdit && (
                                        <div className="fila">
                                            {group.quantify && !catalogs?.demo && <button className="boton chico" type="button" disabled={importing.isPending} onClick={() => importing.mutate(group.id)}>{importing.isPending ? "Importando…" : "Importar historial"}</button>}
                                            {group.quantify && <button className="boton texto chico" type="button" disabled={reparse.isPending} onClick={() => reparse.mutate(group.id)}>Releer</button>}
                                            <button className={`boton chico${group.quantify ? "" : " principal"}`} type="button" disabled={change.isPending} onClick={() => change.mutate({ id: group.id, quantify: !group.quantify })}>
                                                {group.quantify ? "Dejar de cuantificar" : "Cuantificar este grupo"}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
                {!canEdit && <p className="chico suave">Sólo un súper administrador puede cambiar el grupo.</p>}
            </div>
        </Modal>
    );
}

// ---------- Lista de solicitudes ----------

/** Teléfonos uno debajo de otro: con varios números la celda no ensancha la tabla. */
function Phones({ list }: { list: string[] }) {
    if (!list.length) return <Missing />;
    const shown = list.slice(0, 2);
    return (
        <>
            {shown.map((phone) => <div key={phone} style={{ whiteSpace: "nowrap" }}>{fmtPhone(phone)}</div>)}
            {list.length > shown.length && <div className="chico suave">y {list.length - shown.length} más</div>}
        </>
    );
}

function Detail({ item }: { item: Solicitud }) {
    return (
        <div className="detalle-solicitud">
            <dl>
                <dt>Tema</dt><dd>{show(item.tema)}</dd>
                <dt>Atención brindada</dt><dd>{item.respuesta ?? <span className="suave">Sin registrar</span>}</dd>
                <dt>Cargo</dt><dd>{show(item.cargo)}</dd>
                <dt>Teléfono</dt><dd>{item.telefonoTexto ?? <Missing />}</dd>
                <dt>Entregado por</dt><dd>{item.entregadoPor ?? <span className="suave">—</span>}</dd>
                <dt>Registró</dt><dd>{item.senderName || "—"} en {item.chatName}, {fmtDateTime(item.sentAt)}</dd>
                {item.faltantes.length > 0 && <><dt>Faltó registrar</dt><dd className="texto-alerta">{item.faltantes.join(", ")}</dd></>}
            </dl>
            {item.actualizaciones.length > 0 && (
                <section className="actualizaciones">
                    <h3 className="chico">Actualizaciones en el grupo</h3>
                    <ol>
                        {item.actualizaciones.map((update, index) => (
                            <li key={index}>
                                <div className="chico suave">{fmtDateTime(update.sentAt)} · {update.senderName || "—"}</div>
                                <div className="pre">{update.text}</div>
                            </li>
                        ))}
                    </ol>
                </section>
            )}
            <details>
                <summary className="chico">Mensaje original</summary>
                <pre className="mensaje-original">{item.text}</pre>
            </details>
        </div>
    );
}

function SolicitudList({ params, page, setPage }: { params: Record<string, string | undefined>; page: number; setPage: (page: number) => void }) {
    const [open, setOpen] = useState<number | null>(null);
    const { data } = useQuery({
        queryKey: ["solicitudes", "list", params, page],
        queryFn: () => api.get<{ total: number; items: Solicitud[] }>(`/solicitudes${query({ ...params, limit: PAGE, offset: (page - 1) * PAGE })}`),
        placeholderData: keepPreviousData,
    });
    if (!data) return <Loading />;
    const pages = Math.max(1, Math.ceil(data.total / PAGE));
    if (data.total === 0) return <div className="panel"><Empty title="Ninguna solicitud coincide">Prueba con menos filtros u otro periodo.</Empty></div>;
    return (
        <>
            <div className="panel plano desliza">
                <table className="tabla tabla-solicitudes">
                    <thead><tr><th>Fecha</th><th>Atención</th><th>Semáforo</th><th>Persona</th><th className="oculto-movil">Municipio</th><th className="oculto-movil">Teléfono</th><th className="oculto-movil">Tema</th><th>Estatus</th></tr></thead>
                    <tbody>
                        {data.items.map((item) => (
                            <Fragment key={item.id}>
                                <tr className={`enlace${open === item.id ? " abierta" : ""}`} onClick={() => setOpen(open === item.id ? null : item.id)} aria-expanded={open === item.id}>
                                    <td style={{ whiteSpace: "nowrap" }}>{fmtDay(localDate(new Date(item.sentAt)))}</td>
                                    <td>{item.atencion}</td>
                                    <td><SemaforoBadge value={item.semaforo} /></td>
                                    <td className="col-persona"><div className="corta">{show(item.nombre)}</div><div className="chico suave corta">{item.cargo ?? ""}</div></td>
                                    <td className="oculto-movil col-municipio"><div className="corta">{show(item.municipio)}</div></td>
                                    <td className="oculto-movil col-telefonos"><Phones list={item.telefonos} /></td>
                                    <td className="oculto-movil col-tema"><div className="corta">{show(item.tema)}</div><div className="chico suave">{item.temaTipo}</div></td>
                                    <td>
                                        <EstatusBadge value={item.estatus} />
                                        {item.actualizaciones.length > 0 && (
                                            <div className="chico con-actualizaciones" title="Respuestas en el grupo a esta solicitud">
                                                <RefreshCw aria-hidden="true" /> {plural(item.actualizaciones.length, "actualización", "actualizaciones")}
                                            </div>
                                        )}
                                    </td>
                                </tr>
                                {open === item.id && <tr className="fila-detalle"><td colSpan={8}><Detail item={item} /></td></tr>}
                            </Fragment>
                        ))}
                    </tbody>
                </table>
            </div>
            {pages > 1 && (
                <div className="fila fin" style={{ marginTop: "0.75rem" }}>
                    <button className="boton chico" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anteriores</button>
                    <span className="chico">Página {page} de {pages}</span>
                    <button className="boton chico" type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Siguientes</button>
                </div>
            )}
        </>
    );
}

// ---------- Página ----------

export function Solicitudes() {
    const { data: catalogs } = useInfo();
    const user = useUser();
    const today = localDate();
    const [search, setSearch] = useSearchParams();
    const [settings, setSettings] = useState(false);
    const get = (key: string) => search.get(key) ?? "";
    const set = (changes: Record<string, string | null>) => {
        const next = new URLSearchParams(search);
        for (const [key, value] of Object.entries(changes)) {
            if (value) next.set(key, value);
            else next.delete(key);
        }
        if (!("pagina" in changes)) next.delete("pagina");
        setSearch(next, { replace: true });
    };
    /** Tocar lo ya elegido lo quita. */
    const toggle = (key: string, value: string) => set({ [key]: get(key) === value ? null : value });

    const { data: groups } = useQuery({ queryKey: ["solicitudes", "groups"], queryFn: () => api.get<QuantifiedGroup[]>("/solicitudes/groups") });
    const quantified = (groups ?? []).filter((group) => group.quantify);

    const period = (get("periodo") || "todo") as Period;
    const range = periodRange(period, { from: get("desde"), to: get("hasta") }, today);
    const filterKeys = Object.keys(FILTER_LABELS);
    const params: Record<string, string | undefined> = {
        chatId: get("grupo") || undefined,
        from: range.from,
        to: range.to,
        incompletas: get("incompletas") || undefined,
        ...Object.fromEntries(filterKeys.map((key) => [key, get(key) || undefined])),
    };

    const { data: stats, isPlaceholderData } = useQuery({
        queryKey: ["solicitudes", "stats", params],
        queryFn: () => api.get<SolicitudStats>(`/solicitudes/stats${query(params)}`),
        placeholderData: keepPreviousData,
        enabled: quantified.length > 0,
    });
    const { data: options } = useQuery({
        queryKey: ["solicitudes", "options", params.chatId],
        queryFn: () => api.get<SolicitudOptions>(`/solicitudes/options${query({ chatId: params.chatId })}`),
        enabled: quantified.length > 0,
    });
    const simulate = useAction(() => api.post<{ registered: boolean; sender: string }>("/solicitudes/demo/simulate"), [["solicitudes"]], (result) =>
        toast(result.registered ? `Llegó una solicitud de ${result.sender}` : `Llegó un mensaje de ${result.sender} sin estructura: no se cuenta`));

    /** Trae a mano lo que haya llegado al grupo y no se haya registrado. */
    const refresh = useAction(async () => {
        let added = 0;
        for (const group of quantified) added += (await api.post<{ added: number }>(`/solicitudes/groups/${group.id}/import?reciente=1`)).added;
        return added;
    }, [["solicitudes"]], (added) => toast(added ? `Se trajeron ${plural(added, "mensaje nuevo", "mensajes nuevos")} del grupo` : "Todo está al día: no había mensajes nuevos"));

    if (!groups) return <Loading />;

    const header = (
        <div className="titulo">
            <div>
                <h1>Atención ciudadana</h1>
                <p className="suave">
                    {quantified.length === 0 ? "Elige el grupo de WhatsApp que quieres cuantificar." : `Grupo: ${quantified.map((group) => group.name).join(", ")}`}
                    {stats && quantified.length > 0 ? `. ${range.from ? `Del ${fmtDay(range.from)} al ${fmtDay(range.to ?? today)}` : "Desde el primer mensaje registrado"}` : ""}
                </p>
            </div>
            <div className="fila">
                {catalogs?.demo && user.isSuperAdmin && quantified.length > 0 && <button className="boton chico" type="button" disabled={simulate.isPending} onClick={() => simulate.mutate(undefined)}><Send aria-hidden="true" /> Simular mensaje</button>}
                {!catalogs?.demo && user.isSuperAdmin && quantified.length > 0 && (
                    <button className="boton chico" type="button" disabled={refresh.isPending} onClick={() => refresh.mutate(undefined)} title="Traer del grupo los mensajes que falten">
                        <RefreshCw aria-hidden="true" className={refresh.isPending ? "girando" : undefined} /> {refresh.isPending ? "Actualizando…" : "Actualizar"}
                    </button>
                )}
                {quantified.length > 0 && <a className="boton chico" href={`/api/solicitudes/export.csv${query(params)}`} download><Download aria-hidden="true" /> Excel (CSV)</a>}
                <button className="boton chico" type="button" onClick={() => setSettings(true)}><Settings2 aria-hidden="true" /> Grupo</button>
            </div>
        </div>
    );

    if (quantified.length === 0) {
        return (
            <>
                {header}
                <div className="panel">
                    <Empty title="Ningún grupo se está cuantificando">
                        Trae los grupos de tu WhatsApp y elige uno. Desde ese momento, cada mensaje con la forma de una solicitud se cuenta aquí.
                    </Empty>
                    <div className="fila" style={{ justifyContent: "center" }}><button className="boton principal" type="button" onClick={() => setSettings(true)}>Elegir grupo</button></div>
                </div>
                {settings && <GroupSettings onClose={() => setSettings(false)} />}
            </>
        );
    }

    if (!stats) return <>{header}<Loading /></>;
    const { totals } = stats;
    const active = filterKeys.filter((key) => get(key));
    const chipText = (key: string, value: string) => {
        if (value === NONE) return NOT_RECORDED;
        if (key === "persona") return stats.people.find((person) => person.persona === value)?.nombre ?? fmtPhone(value);
        if (key === "municipio") return stats.byMunicipio.find((row) => row.value === value)?.name ?? value;
        if (key === "entregado") return stats.byEntregado.find((row) => row.value === value)?.name ?? value;
        return value;
    };
    const selectFilter = (key: string, label: string, values: string[], withNone = true) => (
        <label className="campo compacto">
            <span>{label}</span>
            <select className="entrada" value={get(key)} onChange={(event) => set({ [key]: event.target.value || null })}>
                <option value="">Todos</option>
                {values.map((value) => <option key={value} value={value}>{value}</option>)}
                {withNone && <option value={NONE}>{NOT_RECORDED}</option>}
            </select>
        </label>
    );
    const structured = percent(totals.solicitudes, totals.mensajes);

    return (
        <>
            {header}

            <div className="panel pila junta filtros-solicitudes" style={{ marginBottom: "1rem" }}>
                <div className="fila entre">
                    <Segmented label="Periodo" value={period} options={PERIODS} onChange={(value) => set({ periodo: value === "todo" ? null : value })} />
                    {period === "otro" && (
                        <div className="fila">
                            <input className="entrada" style={{ width: "auto" }} type="date" aria-label="Desde" value={get("desde")} max={get("hasta") || today} onChange={(event) => set({ desde: event.target.value || null })} />
                            <input className="entrada" style={{ width: "auto" }} type="date" aria-label="Hasta" value={get("hasta")} min={get("desde")} max={today} onChange={(event) => set({ hasta: event.target.value || null })} />
                        </div>
                    )}
                    {quantified.length > 1 && (
                        <select className="entrada" style={{ width: "auto" }} value={get("grupo")} onChange={(event) => set({ grupo: event.target.value || null })} aria-label="Grupo">
                            <option value="">Todos los grupos</option>
                            {quantified.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                        </select>
                    )}
                </div>
                <div className="buscador">
                    <Search aria-hidden="true" />
                    <input className="entrada" type="search" placeholder="Buscar en tema, nombre, municipio, cargo o respuesta" defaultValue={get("q")} key={get("q")}
                        onKeyDown={(event) => { if (event.key === "Enter") set({ q: event.currentTarget.value.trim() || null }); }}
                        onBlur={(event) => { if (event.currentTarget.value.trim() !== get("q")) set({ q: event.currentTarget.value.trim() || null }); }} aria-label="Buscar" />
                </div>
                <div className="rejilla filtros">
                    {selectFilter("atencion", "Atención", options?.atenciones ?? [], false)}
                    {selectFilter("semaforo", "Semáforo", options?.semaforos ?? [])}
                    {selectFilter("estatus", "Estatus", options?.estatus ?? [])}
                    {selectFilter("tema", "Tema", options?.temas ?? [], false)}
                    {selectFilter("cargo", "Cargo", options?.cargos ?? [])}
                    {selectFilter("capturista", "Registró", options?.capturistas ?? [], false)}
                    <label className="campo compacto">
                        <span>Teléfono</span>
                        <input className="entrada" inputMode="numeric" placeholder="Número o parte" defaultValue={get("telefono")} key={get("telefono")}
                            onKeyDown={(event) => { if (event.key === "Enter") set({ telefono: event.currentTarget.value.replace(/\D/g, "") || null }); }}
                            onBlur={(event) => { const value = event.currentTarget.value.replace(/\D/g, ""); if (value !== get("telefono")) set({ telefono: value || null }); }} />
                    </label>
                </div>
                {(active.length > 0 || get("incompletas")) && (
                    <div className="fila fichas-filtro">
                        {active.map((key) => (
                            <button key={key} type="button" className="ficha-filtro" onClick={() => set({ [key]: null })} aria-label={`Quitar filtro ${FILTER_LABELS[key]}`}>
                                <span className="suave">{FILTER_LABELS[key]}:</span> {chipText(key, get(key))} <X aria-hidden="true" />
                            </button>
                        ))}
                        {get("incompletas") && <button type="button" className="ficha-filtro" onClick={() => set({ incompletas: null })}>Con datos faltantes <X aria-hidden="true" /></button>}
                        <button className="boton texto chico" type="button" onClick={() => setSearch(period === "todo" ? {} : { periodo: period, ...(get("desde") ? { desde: get("desde") } : {}), ...(get("hasta") ? { hasta: get("hasta") } : {}) }, { replace: true })}>Quitar filtros</button>
                    </div>
                )}
            </div>

            <div className="pila" style={{ opacity: isPlaceholderData ? 0.55 : 1, transition: "opacity 150ms" }}>
                <div className="cifras cifras-solicitudes">
                    <Tile label="Solicitudes" value={totals.solicitudes} note={`${structured}% de ${plural(totals.mensajes, "mensaje", "mensajes")} del grupo`} />
                    <Tile label="Nuevas solicitudes" value={totals.nuevas} note={`${percent(totals.nuevas, totals.solicitudes)}% del total`} onClick={() => toggle("estatus", "Nueva solicitud")} active={get("estatus") === "Nueva solicitud"} />
                    <Tile label="Seguimientos" value={totals.seguimientos} note={`${totals.sinEstatus} sin estatus registrado`} onClick={() => toggle("estatus", "Seguimiento")} active={get("estatus") === "Seguimiento"} />
                    <Tile label="Urgentes" value={totals.urgentes} note={`${percent(totals.urgentes, totals.solicitudes)}% en semáforo rojo`} onClick={() => toggle("semaforo", "Urgente")} active={get("semaforo") === "Urgente"} />
                    <Tile label="Personas atendidas" value={totals.personas} note={`${plural(totals.recurrentes, "regresó", "regresaron")} más de una vez`} />
                    <Tile label="Municipios" value={totals.municipios} note="Con al menos una solicitud" />
                    <Tile label="Con respuesta" value={`${percent(totals.conRespuesta, totals.solicitudes)}%`} note={`${totals.conRespuesta} dicen qué atención se brindó`} />
                    <Tile label="Datos incompletos" value={totals.incompletas} note="Les falta algún dato obligatorio" onClick={() => set({ incompletas: get("incompletas") ? null : "1" })} active={Boolean(get("incompletas"))} />
                </div>

                <section>
                    <h2 className="encabezado-grupo">{plural(totals.solicitudes, "solicitud", "solicitudes")}</h2>
                    <SolicitudList params={params} page={Number(get("pagina")) || 1} setPage={(page) => set({ pagina: String(page) })} />
                </section>

                <section className="panel">
                    <h2 className="fila"><CalendarDays className="icono-titulo" aria-hidden="true" />Solicitudes por mes</h2>
                    <MonthChart rows={stats.byMonth} />
                </section>

                <div className="tablero">
                    <Card icon={ClipboardList} title="Tipo de atención">
                        <Bars rows={stats.byAtencion} onPick={(value) => toggle("atencion", value)} selected={get("atencion")} />
                    </Card>
                    <Card icon={TrafficCone} title="Semáforo">
                        <Bars rows={stats.bySemaforo} onPick={(value) => toggle("semaforo", value)} selected={get("semaforo")} />
                    </Card>
                    <Card icon={BadgeAlert} title="Estatus">
                        <Bars rows={stats.byEstatus} onPick={(value) => toggle("estatus", value)} selected={get("estatus")} />
                    </Card>
                    <Card icon={Tag} title="Temas" note="Clasificados por palabras clave del tema.">
                        <Bars rows={stats.byTema} onPick={(value) => value !== NONE && toggle("tema", value)} selected={get("tema")} limit={8} />
                    </Card>
                    <Card icon={MapPin} title="Municipios">
                        <Bars rows={stats.byMunicipio} onPick={(value) => toggle("municipio", value)} selected={get("municipio")} limit={8} />
                    </Card>
                    <Card icon={Building2} title="Cargo de quien solicita">
                        <Bars rows={stats.byCargo} onPick={(value) => toggle("cargo", value)} selected={get("cargo")} />
                    </Card>
                    <Card icon={CalendarDays} title="Día de la semana">
                        <Bars rows={stats.byWeekday} limit={7} />
                    </Card>
                    <Card icon={MessageCircle} title="Quién registra en el grupo">
                        <Bars rows={stats.byCapturista} onPick={(value) => toggle("capturista", value)} selected={get("capturista")} />
                    </Card>
                    <Card icon={UserRound} title="Entregado por" note="Porcentaje del total de solicitudes; sólo algunas dicen quién entregó.">
                        <Bars base={totals.solicitudes} rows={stats.byEntregado} onPick={(value) => toggle("entregado", value)} selected={get("entregado")} empty="Ninguna dice quién entregó." />
                    </Card>
                    <Card icon={FileWarning} title="Datos que faltan" note="Porcentaje de solicitudes a las que les faltó cada dato obligatorio.">
                        <Bars rows={stats.byFaltante} empty="Todas las solicitudes vienen completas." limit={7} base={totals.solicitudes} />
                    </Card>
                </div>

            </div>

            {settings && <GroupSettings onClose={() => setSettings(false)} />}
        </>
    );
}
