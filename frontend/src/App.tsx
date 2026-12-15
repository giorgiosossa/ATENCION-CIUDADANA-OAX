import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router";
import { ApiError, api, setApiArea } from "./api.ts";
import { Layout } from "./components/Layout.tsx";
import { Loading, Toasts } from "./components/ui.tsx";
import { UserContext } from "./hooks.ts";
import { Account } from "./pages/Account.tsx";
import { Login } from "./pages/Login.tsx";
import { Solicitudes } from "./pages/Solicitudes.tsx";
import { Usuarios } from "./pages/Usuarios.tsx";
import { WhatsApp } from "./pages/WhatsApp.tsx";
import { disablePush, pushState } from "./push.ts";
import type { User } from "./types.ts";

/**
 * Borra lo que se había cargado para el usuario anterior, sin tocar "me":
 * `client.clear()` también elimina esa consulta y la pantalla, que la está
 * observando, se queda esperando un dato que ya no le llega.
 */
export function dropUserData(client: QueryClient) {
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
}

export async function logout(client: QueryClient) {
    if ((await pushState().catch(() => "off")) === "on") await disablePush().catch(() => undefined);
    await api.post("/auth/logout").catch(() => undefined);
    setApiArea(null);
    dropUserData(client);
    client.setQueryData(["me"], null);
}

export function App() {
    const client = useQueryClient();
    const me = useQuery({
        queryKey: ["me"],
        queryFn: () => api.get<User>("/auth/me").catch((error) => { if (error instanceof ApiError && error.status === 401) return null; throw error; }),
        staleTime: Infinity,
    });

    // Si la sesión vence a media jornada, cualquier petición nos regresa a la entrada.
    useEffect(() => {
        const onExpired = () => client.setQueryData(["me"], null);
        window.addEventListener("sesion-cerrada", onExpired);
        return () => window.removeEventListener("sesion-cerrada", onExpired);
    }, [client]);

    if (me.isPending) return <Loading />;
    if (me.isError) {
        return (
            <div className="entrar">
                <form onSubmit={(event) => { event.preventDefault(); me.refetch(); }}>
                    <h1>Atención ciudadana</h1>
                    <p>No hay conexión con el servidor. Revisa que estés conectado a la red de la planta.</p>
                    <button className="boton principal">Reintentar</button>
                </form>
            </div>
        );
    }

    const user = me.data;
    if (!user) return <><Login onLogin={(logged) => { dropUserData(client); client.setQueryData(["me"], logged); }} /><Toasts /></>;

    return (
        <UserContext.Provider value={user}>
            <Routes>
                <Route element={<Layout />}>
                    <Route path="/atencion" element={<Solicitudes />} />
                    {user.isSuperAdmin && <Route path="/whatsapp" element={<WhatsApp />} />}
                    {user.isSuperAdmin && <Route path="/usuarios" element={<Usuarios />} />}
                    <Route path="/cuenta" element={<Account />} />
                    <Route path="*" element={<Navigate to="/atencion" replace />} />
                </Route>
            </Routes>
            <Toasts />
        </UserContext.Provider>
    );
}
