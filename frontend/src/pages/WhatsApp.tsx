import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../api.ts";
import { Confirm, Loading, toast } from "../components/ui.tsx";
import { fmtWhen } from "../format.ts";
import { useAction } from "../hooks.ts";
import type { WhatsAppStatus } from "../types.ts";

/** Vinculación del teléfono con Evolution API. El grupo a cuantificar se elige en Atención ciudadana. */

const STATE: Record<WhatsAppStatus["state"], { label: string; tone: string; help: string }> = {
    open: { label: "Conectado", tone: "verde", help: "El teléfono está vinculado y se registran los mensajes del grupo que se cuantifica." },
    connecting: { label: "Esperando el código QR", tone: "ambar", help: "Escanea el código con el teléfono para terminar de vincularlo." },
    close: { label: "Desconectado", tone: "rojo", help: "Los mensajes del grupo NO se están registrando. Vuelve a vincular el teléfono." },
    unknown: { label: "Sin respuesta de Evolution", tone: "ambar", help: "No pudimos preguntarle a Evolution API. Revisa que el servicio esté encendido." },
    not_configured: { label: "Sin vincular", tone: "gris", help: "Todavía no se ha vinculado ningún teléfono." },
};

export function WhatsApp() {
    const { data: status } = useQuery({ queryKey: ["whatsapp", "status"], queryFn: () => api.get<WhatsAppStatus>("/whatsapp/status"), refetchInterval: 20_000 });
    const [qr, setQr] = useState<string | null>(null);
    const [confirmLogout, setConfirmLogout] = useState(false);
    const [confirmReset, setConfirmReset] = useState(false);
    const [borrarDatos, setBorrarDatos] = useState(false);

    const connect = useAction(() => api.post<{ state: string; qr: string | null }>("/whatsapp/connect"), [["whatsapp"]], (result) => {
        setQr(result.qr);
        if (!result.qr) toast("El teléfono ya está vinculado");
    });
    const logout = useAction(() => api.post("/whatsapp/logout"), [["whatsapp"]], () => { setConfirmLogout(false); setQr(null); toast("Teléfono desvinculado"); });

    const reset = useAction(
        () => api.post<{ grupos: number; mensajes: number; solicitudes: number }>("/whatsapp/reset", { borrarDatos }),
        [["whatsapp"], ["solicitudes"]],
        (result) => {
            setConfirmReset(false);
            setQr(null);
            toast(borrarDatos ? `Teléfono quitado. Se borraron ${result.solicitudes} solicitudes y ${result.mensajes} mensajes de ${result.grupos} grupos.` : "Teléfono quitado. Ya puedes vincular otro.");
        },
    );

    // Evolution renueva el QR cada tanto y avisa cuando el teléfono queda vinculado.
    useEffect(() => {
        const onEvent = (event: Event) => {
            const detail = (event as CustomEvent<{ qr?: string; state?: string }>).detail;
            if (detail.qr) setQr(detail.qr);
            if (detail.state === "open") setQr(null);
        };
        window.addEventListener("whatsapp", onEvent);
        return () => window.removeEventListener("whatsapp", onEvent);
    }, []);

    if (!status) return <Loading />;
    const state = STATE[status.state];

    return (
        <>
            <div className="titulo"><h1>WhatsApp</h1></div>
            <div className="pila" style={{ maxWidth: "40rem" }}>
                <section className="panel pila">
                    <div className="fila entre">
                        <h2>Teléfono vinculado</h2>
                        <span className={`sello ${state.tone}`}>{state.label}</span>
                    </div>
                    {status.demo ? (
                        <p className="aviso ambar">Modo demostración: no hay un teléfono vinculado. En Atención ciudadana, “Simular mensaje” hace llegar mensajes de ejemplo por el mismo camino que uno real.</p>
                    ) : !status.configured ? (
                        <p className="aviso ambar">Falta configurar Evolution API en el servidor (EVOLUTION_API_URL y EVOLUTION_API_KEY en el archivo .env).</p>
                    ) : (
                        <>
                            <p>{state.help}</p>
                            {status.lastMessageAt && <p className="chico suave">Último mensaje registrado: {fmtWhen(status.lastMessageAt).toLowerCase()}.</p>}
                            {qr && status.state !== "open" && (
                                <div className="pila junta">
                                    <img className="qr" src={qr.startsWith("data:") ? qr : `data:image/png;base64,${qr}`} alt="Código QR para vincular WhatsApp" />
                                    <p className="chico">En el teléfono: WhatsApp, Dispositivos vinculados, Vincular un dispositivo. El código se renueva solo.</p>
                                </div>
                            )}
                            <div className="fila">
                                {status.state !== "open" && <button className="boton principal" type="button" disabled={connect.isPending} onClick={() => connect.mutate(undefined)}>{connect.isPending ? "Generando código…" : qr ? "Generar otro código" : "Vincular teléfono"}</button>}
                                {status.state === "open" && <button className="boton" type="button" disabled={connect.isPending} onClick={() => connect.mutate(undefined)}>Revisar conexión</button>}
                                {status.state !== "not_configured" && <button className="boton peligro" type="button" onClick={() => setConfirmLogout(true)}>Desvincular</button>}
                                {status.state !== "not_configured" && <button className="boton peligro" type="button" onClick={() => { setBorrarDatos(false); setConfirmReset(true); }}>Cambiar de teléfono</button>}
                            </div>
                        </>
                    )}
                </section>

                <section className="panel pila junta">
                    <h2>Grupo que se cuantifica</h2>
                    <p className="chico suave">Con el teléfono vinculado, ve a Atención ciudadana y pulsa “Grupo” para traer tus grupos y elegir cuál cuantificar.</p>
                    <div><Link className="boton" to="/atencion">Ir a Atención ciudadana</Link></div>
                </section>
            </div>

            {confirmLogout && (
                <Confirm title="Desvincular el teléfono" action="Desvincular" danger busy={logout.isPending} onClose={() => setConfirmLogout(false)} onConfirm={() => logout.mutate(undefined)}>
                    <p>Se dejarán de registrar los mensajes del grupo hasta que vuelvas a escanear el código QR.</p>
                </Confirm>
            )}

            {confirmReset && (
                <Confirm title="Cambiar de teléfono" action={borrarDatos ? "Quitar y borrar" : "Quitar teléfono"} danger busy={reset.isPending} onClose={() => setConfirmReset(false)} onConfirm={() => reset.mutate(undefined)}>
                    <p>Se quita el teléfono vinculado y se borra lo que el servidor de WhatsApp guardó de él (sus chats y mensajes), para que otra persona pueda vincular el suyo y traer sus grupos.</p>
                    <label className="fila junta" style={{ alignItems: "flex-start", marginTop: "0.75rem" }}>
                        <input type="checkbox" checked={borrarDatos} onChange={(event) => setBorrarDatos(event.target.checked)} />
                        <span>Borrar también de la app los grupos del teléfono anterior, con sus mensajes y solicitudes. <strong>No se puede deshacer.</strong> Si no lo marcas, el historial se conserva.</span>
                    </label>
                </Confirm>
            )}
        </>
    );
}
