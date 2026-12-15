import { useQuery } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { api } from "../api.ts";
import { Confirm, Field, Loading, Modal, Segmented, toast } from "../components/ui.tsx";
import { useAction, useUser } from "../hooks.ts";
import type { ManagedUser } from "../types.ts";

/**
 * Dos tipos de acceso:
 * - Administrador: ve el tablero, enlaza WhatsApp, elige el grupo y crea usuarios.
 * - Consulta: sólo ve el tablero y descarga el Excel.
 */
type Kind = "admin" | "consulta";
const KINDS: { value: Kind; label: string }[] = [
    { value: "consulta", label: "Consulta" },
    { value: "admin", label: "Administrador" },
];
const kindOf = (user: ManagedUser): Kind => (user.isSuperAdmin ? "admin" : "consulta");
const access = (kind: Kind) => (kind === "admin" ? { role: "admin", isSuperAdmin: true } : { role: "supervisor", isSuperAdmin: false });

interface Draft {
    name: string;
    username: string;
    password: string;
    kind: Kind;
}

function UserForm({ user, onClose }: { user?: ManagedUser; onClose: () => void }) {
    const [draft, setDraft] = useState<Draft>({ name: user?.name ?? "", username: user?.username ?? "", password: "", kind: user ? kindOf(user) : "consulta" });
    const set = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }));
    const save = useAction(
        () => {
            const body = { name: draft.name, username: draft.username, ...access(draft.kind), ...(draft.password ? { password: draft.password } : {}) };
            return user ? api.patch(`/users/${user.id}`, body) : api.post("/users", body);
        },
        [["users"]],
        () => {
            toast(user ? "Usuario actualizado" : `Usuario ${draft.username} creado`);
            onClose();
        },
    );

    return (
        <Modal
            title={user ? `Editar a ${user.name}` : "Nuevo usuario"}
            onClose={onClose}
            footer={<button className="boton principal" type="submit" form="usuario" disabled={save.isPending}>{save.isPending ? "Guardando…" : user ? "Guardar cambios" : "Crear usuario"}</button>}
        >
            <form id="usuario" className="pila" onSubmit={(event) => { event.preventDefault(); save.mutate(undefined); }}>
                <Field label="Nombre"><input className="entrada" value={draft.name} onChange={(event) => set({ name: event.target.value })} required maxLength={120} autoFocus /></Field>
                <Field label="Usuario" hint="Con el que inicia sesión: letras, números, punto o guiones.">
                    <input className="entrada" value={draft.username} onChange={(event) => set({ username: event.target.value.trim() })} required minLength={3} maxLength={40} pattern="[A-Za-z0-9._\-]+" autoCapitalize="off" autoComplete="off" />
                </Field>
                <Field label={user ? "Contraseña nueva" : "Contraseña"} hint={user ? "Déjala vacía para no cambiarla. Al cambiarla se cierran sus sesiones abiertas." : "Al menos 6 caracteres. Compártela con la persona y pídele que la cambie en Mi cuenta."}>
                    <input className="entrada" type="text" value={draft.password} onChange={(event) => set({ password: event.target.value })} required={!user} minLength={6} maxLength={200} autoComplete="new-password" />
                </Field>
                <Segmented label="Tipo de acceso" value={draft.kind} options={KINDS} onChange={(kind) => set({ kind })} />
                <p className="suave">{draft.kind === "admin" ? "Puede enlazar WhatsApp, elegir el grupo y crear o quitar usuarios." : "Sólo ve el tablero y descarga el Excel."}</p>
            </form>
        </Modal>
    );
}

export function Usuarios() {
    const me = useUser();
    const { data: users } = useQuery({ queryKey: ["users"], queryFn: () => api.get<ManagedUser[]>("/users") });
    const [editing, setEditing] = useState<ManagedUser | "nuevo" | null>(null);
    const [removing, setRemoving] = useState<ManagedUser | null>(null);
    const toggle = useAction((user: ManagedUser) => api.patch(`/users/${user.id}`, { active: !user.active }), [["users"]], (_result, user) =>
        toast(user.active ? `${user.name} ya no puede entrar` : `${user.name} puede entrar de nuevo`));
    const remove = useAction((user: ManagedUser) => api.delete(`/users/${user.id}`), [["users"]], (_result, user) => {
        toast(`${user.name} eliminado`);
        setRemoving(null);
    });

    if (!users) return <Loading />;

    return (
        <>
            <div className="titulo">
                <div>
                    <h1>Usuarios</h1>
                    <p className="suave">Quién puede entrar a la app y qué puede hacer.</p>
                </div>
                <div className="fila">
                    <button className="boton principal chico" type="button" onClick={() => setEditing("nuevo")}><UserPlus aria-hidden="true" /> Nuevo usuario</button>
                </div>
            </div>

            <div className="panel plano desliza">
                <table className="tabla">
                    <thead>
                        <tr><th>Nombre</th><th>Usuario</th><th>Acceso</th><th>Estado</th><th aria-label="Acciones" /></tr>
                    </thead>
                    <tbody>
                        {users.map((user) => (
                            <tr key={user.id}>
                                <td>{user.name}{user.id === me.id && <span className="suave"> (tú)</span>}</td>
                                <td>{user.username}</td>
                                <td>{kindOf(user) === "admin" ? "Administrador" : "Consulta"}</td>
                                <td>{user.active ? <span className="sello">Activo</span> : <span className="sello rojo">Sin acceso</span>}</td>
                                <td>
                                    <div className="fila" style={{ justifyContent: "flex-end", flexWrap: "nowrap" }}>
                                        <button className="boton texto chico" type="button" onClick={() => setEditing(user)}>Editar</button>
                                        {user.id !== me.id && (
                                            <>
                                                <button className="boton texto chico" type="button" disabled={toggle.isPending} onClick={() => toggle.mutate(user)}>{user.active ? "Quitar acceso" : "Dar acceso"}</button>
                                                <button className="boton texto chico" type="button" onClick={() => setRemoving(user)}>Eliminar</button>
                                            </>
                                        )}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {editing && <UserForm user={editing === "nuevo" ? undefined : editing} onClose={() => setEditing(null)} />}
            {removing && (
                <Confirm title={`¿Eliminar a ${removing.name}?`} action="Eliminar" danger busy={remove.isPending} onConfirm={() => remove.mutate(removing)} onClose={() => setRemoving(null)}>
                    <p>Ya no podrá entrar y su usuario se borra. Si sólo quieres impedirle la entrada por un tiempo, usa "Quitar acceso".</p>
                </Confirm>
            )}
        </>
    );
}
