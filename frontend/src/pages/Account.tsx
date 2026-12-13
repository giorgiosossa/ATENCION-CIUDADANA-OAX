import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { logout as endSession } from "../App.tsx";
import { Field, toast, toastError } from "../components/ui.tsx";
import { useUser } from "../hooks.ts";
import { disablePush, enablePush, pushState, type PushState } from "../push.ts";

const PUSH_HELP: Record<Exclude<PushState, "on" | "off">, string> = {
    insecure: "Las notificaciones en el teléfono sólo funcionan si la app se abre con https://. Pide a sistemas la dirección segura. Mientras tanto, los avisos aparecen en la campana dentro de la app.",
    unsupported: "Este navegador no permite notificaciones. En iPhone, primero agrega la app a la pantalla de inicio (Compartir, Agregar a inicio) y ábrela desde ahí.",
    denied: "Las notificaciones están bloqueadas para esta página. Actívalas en los ajustes del navegador y vuelve a intentarlo.",
};

export function Account() {
    const user = useUser();
    const client = useQueryClient();
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [push, setPush] = useState<PushState | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => { pushState().then(setPush); }, []);

    const changePassword = async (event: React.FormEvent) => {
        event.preventDefault();
        try {
            await api.post("/auth/password", { current, next });
            setCurrent("");
            setNext("");
            toast("Contraseña cambiada");
        } catch (error) {
            toastError(error);
        }
    };

    const togglePush = async () => {
        setBusy(true);
        try {
            const state = push === "on" ? await disablePush() : await enablePush();
            setPush(state);
            if (state === "on") {
                await api.post("/notifications/push/test");
                toast("Notificaciones activadas. Te enviamos una de prueba.");
            }
        } catch (error) {
            toastError(error);
        } finally {
            setBusy(false);
        }
    };

    const logout = () => void endSession(client);

    return (
        <>
            <div className="titulo">
                <div>
                    <h1>{user.name}</h1>
                    <p className="suave">{user.title ? `${user.title}, ` : ""}usuario {user.username}{user.isSuperAdmin ? ", súper administrador" : ""}</p>
                </div>
                <button className="boton" type="button" onClick={logout}>Cerrar sesión</button>
            </div>

            <div className="pila" style={{ maxWidth: "36rem" }}>
                <section className="panel pila">
                    <h2>Notificaciones en este dispositivo</h2>
                    {push === null ? null : push === "on" || push === "off" ? (
                        <>
                            <p>{push === "on" ? "Activadas. Te avisaremos aunque la app esté cerrada, por ejemplo si WhatsApp se desconecta." : "Recibe un aviso en este teléfono o computadora cuando algo necesite atención, como la desconexión de WhatsApp."}</p>
                            <div><button className={`boton ${push === "on" ? "" : "principal"}`} type="button" disabled={busy} onClick={togglePush}>{push === "on" ? "Desactivar notificaciones" : "Activar notificaciones"}</button></div>
                        </>
                    ) : <p>{PUSH_HELP[push]}</p>}
                </section>

                <form className="panel pila" onSubmit={changePassword}>
                    <h2>Cambiar contraseña</h2>
                    <Field label="Contraseña actual"><input className="entrada" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} required /></Field>
                    <Field label="Contraseña nueva" hint="Al menos 6 caracteres."><input className="entrada" type="password" autoComplete="new-password" minLength={6} value={next} onChange={(event) => setNext(event.target.value)} required /></Field>
                    <div><button className="boton principal">Cambiar contraseña</button></div>
                </form>
            </div>
        </>
    );
}
