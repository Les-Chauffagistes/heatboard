import { getLinkedWorkers } from "@/app/api";
import { useEffect, useRef, useState } from "react";
import { LinkedWorkers } from "../../../../../models/API Payloads/LinkedWorkers";
import Step from "../components/Step";
import Help from "../components/Help";
import CopyField from "../components/CopyField";

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30000;
const PING_INTERVAL_MS = 25000;
const PONG_TIMEOUT_MS = 10000;
// Doit rester identique à WS_CLOSE_UNAUTHORIZED dans src/server/websockets.ts (non importable côté client).
const WS_CLOSE_UNAUTHORIZED = 4001;

export default function S2({ association, token, next }: Readonly<{ association: LinkedWorkers, token: string, next: () => void }>) {
    const nextRef = useRef(next);
    useEffect(() => { nextRef.current = next; });

    const { btc_address, workername } = association;

    const [connected, setConnected] = useState(false);
    const [minerFound, setMinerFound] = useState(false);

    const [unauthorized, setUnauthorized] = useState(false);

    useEffect(() => {
        let ws: WebSocket | null = null;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let pingTimer: ReturnType<typeof setInterval> | undefined;
        let pongTimer: ReturnType<typeof setTimeout> | undefined;
        let attempt = 0;
        let stopped = false;

        function found() {
            stopped = true;
            setMinerFound(true);
            nextRef.current();
        }

        function scheduleReconnect() {
            if (stopped) return;
            clearTimeout(timer);
            // Backoff exponentiel plafonné, avec jitter pour éviter les reconnexions simultanées.
            const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** attempt) * (0.5 + Math.random() / 2);
            attempt++;
            timer = setTimeout(connect, delay);
        }

        // Abandonne un socket sans attendre son handshake de fermeture (qui peut traîner sur un lien mort).
        function drop(socket: WebSocket) {
            socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
            try { socket.close(); } catch { /* déjà fermé */ }
            if (ws === socket) ws = null;
            clearInterval(pingTimer);
            clearTimeout(pongTimer);
            setConnected(false);
        }

        function connect() {
            if (stopped) return;
            const socket = new WebSocket(`../api/${btc_address}/workernames/${workername}/ws?token=` + token);
            ws = socket;
            socket.onopen = () => {
                attempt = 0;
                setConnected(true);
                pingTimer = setInterval(() => {
                    if (socket.readyState !== WebSocket.OPEN) return;
                    socket.send(JSON.stringify({ type: "ping" }));
                    clearTimeout(pongTimer);
                    pongTimer = setTimeout(() => { drop(socket); scheduleReconnect(); }, PONG_TIMEOUT_MS);
                }, PING_INTERVAL_MS);
                // Un "ready" envoyé pendant une coupure est perdu : on revérifie l'état à chaque (re)connexion.
                getLinkedWorkers(btc_address).then((res) => {
                    if (!stopped && res?.[0]?.status === "done") found();
                }).catch(() => {});
            };
            socket.onmessage = (event) => {
                clearTimeout(pongTimer);
                try {
                    if (JSON.parse(event.data).ready) found();
                } catch {
                    // message non JSON : ignoré
                }
            };
            socket.onclose = (event) => {
                clearInterval(pingTimer);
                clearTimeout(pongTimer);
                setConnected(false);
                if (event.code === WS_CLOSE_UNAUTHORIZED) {
                    // Token refusé : réessayer avec le même token ne servirait à rien.
                    stopped = true;
                    setUnauthorized(true);
                    return;
                }
                scheduleReconnect();
            };
        }

        function retryNow() {
            if (stopped || ws?.readyState === WebSocket.OPEN || ws?.readyState === WebSocket.CONNECTING) return;
            clearTimeout(timer);
            attempt = 0;
            connect();
        }
        function onVisible() { if (document.visibilityState === "visible") retryNow(); }
        window.addEventListener("online", retryNow);
        document.addEventListener("visibilitychange", onVisible);

        connect();
        return () => {
            stopped = true;
            clearTimeout(timer);
            clearInterval(pingTimer);
            clearTimeout(pongTimer);
            window.removeEventListener("online", retryNow);
            document.removeEventListener("visibilitychange", onVisible);
            if (ws) drop(ws);
        };
    }, [btc_address, workername, token]);

    let status = "Reconnexion au serveur…";
    if (unauthorized) status = "Session expirée : rechargez la page.";
    else if (minerFound) status = "Mineur connecté !";
    else if (connected) status = "En attente de votre premier mineur…";

    return (
        <div className="step-form">
            <Step number={2} title="Configurer votre mineur" />
            <p>Renseignez ces valeurs dans votre mineur pour l&apos;associer à <strong>{workername}</strong>.</p>

            <CopyField label="URL stratum" value="stratum+tcp://chauffagistes-pool.fr:3333" />
            <CopyField label="User" value={`${btc_address}.${workername}`} />
            <CopyField label="Password" value={String(association.code ?? "")} />

            <output className="waiting">
                <span className="pulse" aria-hidden="true" />
                {status}
            </output>
            <Help summary="Et ensuite ?">
                Dès qu&apos;un mineur se connecte avec ces paramètres, vous passez automatiquement à l&apos;étape suivante.
            </Help>
        </div>
    );
}
