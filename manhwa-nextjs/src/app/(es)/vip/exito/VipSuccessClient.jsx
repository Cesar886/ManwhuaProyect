'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '@/api/client';
import styles from './VipSuccess.module.css';

export default function VipSuccessClient() {
    const params = useSearchParams();
    const [message, setMessage] = useState('Estamos confirmando tu pago...');
    const [confirmed, setConfirmed] = useState(false);

    useEffect(() => {
        const sessionId = params.get('session_id');
        if (!sessionId) {
            setMessage('No se encontró la sesión de pago.');
            return;
        }
        let cancelled = false;
        api.get('stripe', `checkout-status?session_id=${encodeURIComponent(sessionId)}`)
            .then((result) => {
                if (cancelled) return;
                if (result?.vip) {
                    setConfirmed(true);
                    setMessage('Tu acceso VIP ya está activo.');
                } else if (result?.paid) {
                    setMessage('El pago fue recibido. Actualiza tu sesión en unos segundos.');
                } else {
                    setMessage('El pago aún no aparece como confirmado.');
                }
            })
            .catch((error) => {
                if (!cancelled) {
                    console.error('No se pudo confirmar el pago VIP:', error);
                    setMessage('No pudimos confirmar el pago automáticamente.');
                }
            });
        return () => { cancelled = true; };
    }, [params]);

    return (
        <main className={styles.page}>
            <section className={styles.card} aria-live="polite">
                <div className={styles.mark}>{confirmed ? '✓' : '✦'}</div>
                <p className={styles.eyebrow}>VIP IMPERIAL</p>
                <h1>{confirmed ? 'Tu acceso está activo' : 'Pago recibido'}</h1>
                <p className={styles.message}>{message}</p>
                <a className={styles.link} href="/vip">Volver a VIP</a>
            </section>
        </main>
    );
}
