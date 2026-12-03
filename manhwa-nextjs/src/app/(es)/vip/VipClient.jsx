'use client';

import { useState } from 'react';
import { Box, Container, Stack, Text, Group, Button, Center, SimpleGrid, Modal, Divider, Badge } from '@mantine/core';
import {
    IconX,
    IconCheck,
    IconSparkles,
    IconDownload,
    IconBolt,
    IconAdFilled,
    IconHeartFilled,
    IconMoodSmileBeam,
    IconPin,
    IconCrown,
    IconShieldStar,
    IconListDetails,
    IconFlask,
    IconStar,
    IconSettings,
    IconCreditCard,
    IconPlayerPause,
    IconCalendarDue,
    IconReceipt,
} from '@tabler/icons-react';
import Link from 'next/link';
import Header from '@/components/Header';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/api/client';
import styles from './Vip.module.css';

const FEATURES = [
    // {
    //     icon: IconInfinity,
    //     title: 'Scroll infinito',
    //     desc: 'Lee capítulo tras capítulo sin cortes, paginación ni pausas. Solo tú y la historia.',
    // },
    {
        icon: IconDownload,
        title: 'Descarga offline',
        desc: 'Guarda tus manhwas favoritos y léelos sin conexión, donde y cuando quieras.',
    },
    {
        icon: IconBolt,
        title: 'IA uso extendido',
        desc: 'Recomendaciones y búsquedas inteligentes extendidas.',
    },
    {
        icon: IconAdFilled,
        title: 'Cero anuncios',
        desc: 'Una experiencia de lectura limpia, rápida y sin interrupciones comerciales.',
    },
    {
        icon: IconListDetails,
        title: 'Colecciones ilimitadas',
        desc: 'Crea todas las colecciones personalizadas que quieras. Los usuarios gratis solo tienen Favoritos.',
    },
    {
        icon: IconMoodSmileBeam,
        title: 'Reacciones exclusivas',
        desc: 'Emojis premium que solo los VIP pueden usar en comentarios y reseñas.',
    },
    {
        icon: IconPin,
        title: 'Fija tus comentarios',
        desc: 'Destaca tu opinión arriba de la conversación y haz que la comunidad la vea primero.',
    },
    {
        icon: IconShieldStar,
        title: 'Badge & perfil VIP',
        desc: 'Insignia visible, nombre en dorado y perfil destacado.',
    },
    {
        icon: IconFlask,
        title: 'Funciones beta',
        desc: 'Prueba las nuevas funciones antes que nadie y ayuda a decidir el rumbo del imperio.',
    },
    {
        icon: IconHeartFilled,
        title: 'Apoyas nuestros servicios',
        desc: 'Al hacerte VIP ayudas a que mantengamos y mejoremos la plataforma para que el servicio siga activo.',
    },
];

const STATUS_PERKS = [
    { icon: IconCrown,     title: 'Nombre destacado',       desc: 'Visible en dorado en toda la comunidad.' },
    { icon: IconStar,      title: 'Comentarios destacados', desc: 'Tus opiniones suben arriba automáticamente.' },
    { icon: IconFlask,     title: 'Acceso anticipado',      desc: 'Funciones beta antes del lanzamiento público.' },
];

const VIP_PLANS = [
    { duration: '1 mes', vipDays: '30', price: '3', note: 'Facturación mensual' },
    { duration: '3 meses', vipDays: '90', price: '8', note: 'Acceso VIP por 90 días', featured: true },
    { duration: '6 meses', vipDays: '180', price: '15', note: 'Acceso VIP por 180 días' },
    { duration: '12 meses', vipDays: '365', price: '25', note: 'Acceso VIP por 1 año' },
    { duration: 'Por siempre', vipDays: 'lifetime', price: '50', note: 'Acceso VIP permanente' },
];

const COMPARISON = [
    { feature: 'Leer manhwas',               free: true,  vip: true  },
    { feature: 'IA Imperial Pro',            freeLabel: '15 búsquedas / día', vipLabel: 'Uso Extendido + Mayor Precisión' },
    { feature: 'XP por capítulo',            freeLabel: '×1',       vipLabel: '×3' },
    // { feature: 'Scroll infinito',            free: false, vip: true  },
    { feature: 'Descarga offline',           free: false, vip: true  },
    { feature: 'Sin anuncios',               free: false, vip: true  },
    { feature: 'Badge & perfil VIP',         free: false, vip: true  },
    { feature: 'Reacciones exclusivas',      free: false, vip: true  },
    { feature: 'Fijar comentarios',          free: false, vip: true  },
    { feature: 'Funciones beta',             free: false, vip: true  },
];

function FreeCell({ free, freeLabel }) {
    if (freeLabel) {
        return (
            <Center className={styles.compareCell}>
                <span className={styles.labelFree}>{freeLabel}</span>
            </Center>
        );
    }
    return (
        <Center className={styles.compareCell}>
            {free
                ? <span className={styles.checkIcon}><IconCheck size={16} stroke={2.5} /></span>
                : <span className={styles.crossIcon}><IconX size={16} stroke={2.5} /></span>
            }
        </Center>
    );
}

function VipCell({ vip, vipLabel }) {
    if (vipLabel) {
        return (
            <Center className={`${styles.compareCell} ${styles.compareCellVip}`}>
                <span className={styles.labelVip}>{vipLabel}</span>
            </Center>
        );
    }
    return (
        <Center className={`${styles.compareCell} ${styles.compareCellVip}`}>
            {vip
                ? <span className={styles.checkIconVip}><IconCheck size={16} stroke={3} /></span>
                : <span className={styles.crossIcon}><IconX size={16} stroke={2.5} /></span>
            }
        </Center>
    );
}

function CompareRow({ feature, free, vip, freeLabel, vipLabel, isLast }) {
    return (
        <div className={`${styles.compareRow} ${isLast ? styles.compareRowLast : ''}`}>
            <Text size="sm" className={styles.compareFeature}>{feature}</Text>
            <FreeCell free={free} freeLabel={freeLabel} />
            <VipCell vip={vip} vipLabel={vipLabel} />
        </div>
    );
}

function FeatureCard({ icon: Icon, title, desc, index }) {
    return (
        <div className={styles.featureCard}>
            <span className={styles.featureNumber}>{String(index + 1).padStart(2, '0')}</span>
            <div className={styles.featureCardInner}>
                <div className={styles.featureIconWrap}>
                    <Icon size={22} stroke={1.8} className={styles.featureIcon} />
                </div>
                <Text fw={700} size="md" className={styles.featureTitle} mt={16} mb={6}>
                    {title}
                </Text>
                <Text size="sm" className={styles.featureDesc}>
                    {desc}
                </Text>
            </div>
        </div>
    );
}

export default function VipClient() {
    const { user, openLogin } = useAuth();
    const alreadyVip = Boolean(user?.isPremium || user?.role === 'vip');
    const currentVipDays = String(user?.vipDays || user?.vip_days || '');
    const [checkoutBusy, setCheckoutBusy] = useState(false);
    const [checkoutError, setCheckoutError] = useState('');
    const [manageOpen, setManageOpen] = useState(false);
    const [manageTab, setManageTab] = useState('overview');
    const [pauseRequested, setPauseRequested] = useState(false);
    const [cancelRequested, setCancelRequested] = useState(false);
    const [portalBusy, setPortalBusy] = useState(false);
    const [portalError, setPortalError] = useState('');

    const openBillingPortal = async () => {
        if (!user) { openLogin(); return; }
        setPortalBusy(true);
        setPortalError('');
        try {
            const result = await api.post('stripe', 'billing-portal');
            if (!result?.url || new URL(result.url).protocol !== 'https:') throw new Error('Enlace del portal inválido.');
            window.location.assign(result.url);
        } catch (error) {
            setPortalError(error.message || 'No se pudo abrir el portal de Stripe.');
            setPortalBusy(false);
        }
    };

    const startCheckout = async (vipDays = '30') => {
        if (!user) { openLogin(); return; }
        setCheckoutBusy(true);
        setCheckoutError('');
        try {
            const result = await api.post('stripe', 'checkout', { vip_days: vipDays });
            if (!result?.url || new URL(result.url).protocol !== 'https:') throw new Error('Enlace de pago inválido.');
            window.location.assign(result.url);
        } catch (error) {
            setCheckoutError(error.message || 'No se pudo iniciar el pago.');
            setCheckoutBusy(false);
        }
    };

    return (
        <Box bg="var(--page-bg)" c="var(--text-color)" mih="100vh">
            <Modal
                opened={manageOpen}
                onClose={() => setManageOpen(false)}
                title={<Group gap={8}><IconSettings size={20} /><span>Administrar membresía</span></Group>}
                centered
                size="lg"
                overlayProps={{ backgroundOpacity: 0.65, blur: 4 }}
                classNames={{ content: styles.manageModal, header: styles.manageModalHeader, title: styles.manageModalTitle, body: styles.manageModalBody }}
            >
                <Stack gap="md">
                    <div className={styles.manageCurrentPlan}>
                        <div>
                            <Text size="xs" tt="uppercase" fw={800} className={styles.manageEyebrow}>Plan actual</Text>
                            <Text fw={800} size="lg">VIP Imperial</Text>
                            <Text size="sm" c="dimmed">Acceso activo · renovación automática según tu plan</Text>
                        </div>
                        <Badge color="yellow" variant="light" leftSection={<IconCrown size={13} />}>Activo</Badge>
                    </div>

                    <div className={styles.manageTabs} role="tablist" aria-label="Opciones de suscripción">
                        {[
                            ['overview', 'Resumen', IconCrown],
                            ['plans', 'Cambiar plan', IconCalendarDue],
                            ['billing', 'Facturación', IconReceipt],
                        ].map(([key, label, Icon]) => (
                            <button key={key} type="button" className={`${styles.manageTab} ${manageTab === key ? styles.manageTabActive : ''}`} onClick={() => setManageTab(key)} role="tab" aria-selected={manageTab === key}>
                                <Icon size={16} /> {label}
                            </button>
                        ))}
                    </div>

                    {manageTab === 'overview' && <Stack gap="sm">
                        <div className={styles.manageActionRow}>
                            <div className={styles.manageActionIcon}><IconPlayerPause size={19} /></div>
                            <div className={styles.manageActionCopy}><Text fw={700}>Pausar membresía</Text><Text size="sm" c="dimmed">Conserva tu cuenta y detén los cobros temporalmente.</Text></div>
                            <Button variant="light" color="gray" size="xs" onClick={() => setPauseRequested((value) => !value)}>{pauseRequested ? 'Pausa solicitada' : 'Pausar'}</Button>
                        </div>
                        <div className={styles.manageActionRow}>
                            <div className={`${styles.manageActionIcon} ${styles.manageActionIconMuted}`}><IconCreditCard size={19} /></div>
                            <div className={styles.manageActionCopy}><Text fw={700}>Método de pago</Text><Text size="sm" c="dimmed">Administra tu tarjeta y datos de cobro.</Text></div>
                            <Button variant="subtle" size="xs" onClick={() => setManageTab('billing')}>Ver</Button>
                        </div>
                        <Divider my={4} />
                        <div className={styles.manageCancelBox}>
                            <div><Text fw={700}>Cancelar membresía</Text><Text size="sm" c="dimmed">Seguirás teniendo acceso hasta el final del periodo pagado.</Text></div>
                            <Button color="red" variant="subtle" size="xs" onClick={() => setCancelRequested((value) => !value)}>{cancelRequested ? 'Cancelación solicitada' : 'Cancelar'}</Button>
                        </div>
                        {(pauseRequested || cancelRequested) && <Text size="xs" c="dimmed">Esta acción quedará sincronizada con tu portal de pagos cuando esté habilitado.</Text>}
                    </Stack>}

                    {manageTab === 'plans' && <Stack gap="sm">
                        <Text size="sm" c="dimmed">Elige el periodo que mejor se adapte a ti. Tu acceso actual no se interrumpe mientras confirmas el cambio.</Text>
                        <div className={styles.managePlanList}>
                            {VIP_PLANS.filter((plan) => plan.vipDays !== 'lifetime').map((plan) => (
                                <div key={plan.duration} className={styles.managePlanRow}>
                                    <div><Text fw={700}>{plan.duration}</Text><Text size="xs" c="dimmed">{plan.note}</Text></div>
                                    <Group gap="xs"><Text fw={800}>${plan.price} USD</Text><Button size="xs" variant={currentVipDays === String(plan.vipDays) ? 'light' : 'outline'} disabled={currentVipDays === String(plan.vipDays)} onClick={() => startCheckout(plan.vipDays)}>{currentVipDays === String(plan.vipDays) ? 'Actual' : 'Elegir'}</Button></Group>
                                </div>
                            ))}
                        </div>
                    </Stack>}

                    {manageTab === 'billing' && <Stack gap="md">
                        <div className={styles.billingCard}><IconCreditCard size={22} /><div><Text fw={700}>Método de pago</Text><Text size="sm" c="dimmed">Gestionado de forma segura por Stripe</Text></div><Button size="xs" variant="light">Actualizar</Button></div>
                        <Text fw={700}>Historial de facturación</Text>
                        <div className={styles.invoiceRow}><div><Text size="sm" fw={600}>VIP Imperial</Text><Text size="xs" c="dimmed">Último pago · pendiente de sincronización</Text></div><Text size="sm" c="dimmed">—</Text></div>
                        <Text size="xs" c="dimmed">Tus recibos aparecerán aquí después de completar la primera facturación.</Text>
                    </Stack>}
                </Stack>
            </Modal>
            <Container size="md" py="sm" className="siteContainer">
                <Header />

                <Stack gap={{ base: 44, sm: 56, md: 64 }} pb={{ base: 48, md: 80 }} className={styles.pageOffset}>

                    {/* ══ HERO ══ */}
                    <section className={styles.hero}>
                        <div className={styles.heroTopLine} aria-hidden="true" />
                        <div className={styles.heroGlow} aria-hidden="true" />
                        <div className={styles.heroGlow2} aria-hidden="true" />

                        <Stack align="center" gap="lg" className={styles.heroContent}>
                            <div className={styles.crownWrap}>
                                        <IconCrown size={58} stroke={2.3} color="#facc15" className={styles.crownShine} />
                            </div>

                            <Stack align="center" gap={14}>
                                <div className={styles.heroBadge}>
                                    <span className={styles.heroBadgeDot} aria-hidden="true" />
                                    <IconSparkles size={12} />
                                    <span>Membresía exclusiva</span>
                                </div>

                                <h1 className={styles.heroTitle}>
                                    <span className={styles.heroTitleVip}>VIP</span>
                                    {' '}
                                    <span className={styles.heroTitleRest}>Imperial</span>
                                </h1>

                                <Text className={styles.heroSubtitle} ta="center" maw={520}>
                                    Lectura sin interrupciones, IA sin límites, badges exclusivos
                                    y todas las ventajas que convierten a un lector en realeza.
                                </Text>
                            </Stack>

                            <Button
                                size="lg"
                                radius="xl"
                                className={styles.ctaButton}
                                leftSection={<IconCrown size={22} stroke={2.3} color="#facc15" className={styles.crownShine} />}
                                onClick={() => startCheckout('30')}
                                loading={checkoutBusy}
                                disabled={alreadyVip}
                            >
                                {alreadyVip ? 'Ya eres VIP' : 'Hazte VIP'}
                            </Button>

                            {alreadyVip && <Button variant="subtle" color="gray" leftSection={<IconSettings size={17} />} onClick={openBillingPortal} loading={portalBusy}>
                                Administrar suscripción
                            </Button>}
                            {portalError && <Text role="alert" c="red" size="sm" ta="center">{portalError}</Text>}

                            {checkoutError && <Text role="alert" c="red" ta="center">{checkoutError}</Text>}

                            <Text className={styles.heroDisclaimer}>
                                Sin anuncios · Sin compromisos · Cancela cuando quieras
                            </Text>

                            {/* ── Quick stats bar ── */}
                            <div className={styles.statsRow}>
                                <div className={styles.statItem}>
                                    <div className={styles.statValue}>∞</div>
                                    <div className={styles.statLabel}>IA uso extendido</div>
                                </div>
                                <div className={styles.statItem}>
                                    <div className={styles.statValue}>0</div>
                                    <div className={styles.statLabel}>Anuncios</div>
                                </div>
                                <div className={styles.statItem}>
                                    <div className={styles.statValue}>×3</div>
                                    <div className={styles.statLabel}>XP por capítulo</div>
                                </div>
                                <div className={styles.statItem}>
                                    <div className={styles.statValue}>10+</div>
                                    <div className={styles.statLabel}>Ventajas premium</div>
                                </div>
                            </div>
                        </Stack>
                    </section>

                    {/* ══ PLANES VIP ══ */}
                    <section>
                        <Stack gap={10} mb={32} align="center">
                            <Text tt="uppercase" size="sm" fw={800} className={styles.sectionEyebrow} style={{ letterSpacing: '0.15em' }}>Planes VIP</Text>
                            <Text fw={900} size="h1" className={styles.sectionTitle} ta="center">Elige tu membresía</Text>
                            <Text size="md" c="dimmed" ta="center" maw={520}>Precios simples, acceso completo a todas las ventajas VIP.</Text>
                        </Stack>

                        <SimpleGrid cols={{ base: 2, md: 5 }} spacing={{ base: 'sm', md: 'md' }}>
                            {VIP_PLANS.map((plan) => (
                                <div key={plan.duration} className={`${styles.planCard} ${plan.featured ? styles.planCardFeatured : ''}`}>
                                    {plan.featured && <span className={styles.planBadge}>Más popular</span>}
                                    <Text fw={800} className={styles.planDuration}>{plan.duration}</Text>
                                    <div className={styles.planPrice}>
                                        <span className={styles.planCurrency}>$</span>{plan.price}
                                        <span className={styles.planUsd}>USD</span>
                                    </div>
                                    <Text size="xs" className={styles.planNote}>{plan.note}</Text>
                                    <Button size="sm" radius="xl" variant="light" className={styles.planButton}
                                        disabled={alreadyVip} loading={checkoutBusy}
                                        onClick={() => startCheckout(plan.vipDays)} fullWidth>
                                        {alreadyVip
                                            ? (currentVipDays === String(plan.vipDays) ? 'Plan actual' : 'Ya tienes VIP')
                                            : 'Elegir plan'}
                                    </Button>
                                </div>
                            ))}
                        </SimpleGrid>
                    </section>

                    {/* ══ COMPARATIVA ══ */}
                    <section>
                        <Stack gap={10} mb={32} align="center">
                            <Text tt="uppercase" size="sm" fw={800} className={styles.sectionEyebrow} style={{ letterSpacing: '0.15em' }}>Comparativa</Text>
                            <Text fw={900} size="h1" className={styles.sectionTitle} ta="center">El antes y el después</Text>
                            <Text size="md" c="dimmed" ta="center" maw={500}>La diferencia entre leer y vivir los manhwas.</Text>
                        </Stack>

                        <div className={styles.compareWrapper}>
                            <div className={styles.compareHeader}>
                                <div className={styles.compareFeature} />

                                <Center className={styles.compareCell}>
                                    <Stack gap={2} align="center">
                                        <Text size="xs" fw={800} className={styles.headerFreeText} tt="uppercase" style={{ letterSpacing: '0.1em' }}>Gratis</Text>
                                        <Text size="xs" className={styles.headerFreeSub} fw={500}>Todos</Text>
                                    </Stack>
                                </Center>

                                <Center className={`${styles.compareCell} ${styles.compareHeaderVip}`}>
                                    <Stack gap={4} align="center">
                                        <Group gap={5}>
                                            <IconCrown size={20} stroke={2.3} color="#facc15" className={styles.crownShine} />
                                            <Text size="xs" fw={800} className={styles.headerVipText} tt="uppercase" style={{ letterSpacing: '0.1em' }}>VIP</Text>
                                        </Group>
                                        <Text size="xs" fw={600} className={styles.headerVipSub}>Todo desbloqueado</Text>
                                    </Stack>
                                </Center>
                            </div>

                            <div className={styles.compareBody}>
                                {COMPARISON.map((row, i) => (
                                    <CompareRow
                                        key={row.feature}
                                        {...row}
                                        isLast={i === COMPARISON.length - 1}
                                    />
                                ))}
                            </div>
                        </div>
                    </section>

                    {/* ══ STATUS / BADGE SHOWCASE ══ */}
                    <section className={styles.statusSection}>
                        <div className={styles.statusBorder} aria-hidden="true" />
                        <div className={styles.statusGlow} aria-hidden="true" />

                        <div className={styles.statusGrid}>
                            <Stack gap="md" className={styles.statusLeft}>
                                <Text tt="uppercase" size="sm" fw={800} className={styles.sectionEyebrow} style={{ letterSpacing: '0.15em' }}>
                                    🏆 Estatus
                                </Text>
                                <Text fw={900} className={styles.statusTitle}>
                                    Destaca en toda la comunidad
                                </Text>
                                <Text size="sm" className={styles.statusDesc}>
                                    Un badge dorado, un nombre que brilla y un perfil que impone respeto.
                                    Lectores VIP son imposibles de ignorar.
                                </Text>

                                <SimpleGrid cols={{ base: 2, md: 1 }} spacing={{ base: 'sm', md: 'md' }} mt={6}>
                                    {STATUS_PERKS.map(({ icon: Icon, title, desc }) => (
                                        <Group key={title} gap={12} wrap="nowrap" align="flex-start">
                                            <div className={styles.statusPerkIcon}>
                                                <Icon size={16} stroke={2} />
                                            </div>
                                            <div>
                                                <Text fw={700} size="sm" className={styles.statusPerkTitle}>{title}</Text>
                                                <Text size="xs" className={styles.statusPerkDesc}>{desc}</Text>
                                            </div>
                                        </Group>
                                    ))}
                                </SimpleGrid>
                            </Stack>

                            {/* ── Comment mockup ── */}
                            <div className={styles.commentMockup}>
                                <Text tt="uppercase" size="xs" fw={700} className={styles.mockupLabel}>
                                    Así se ven tus comentarios
                                </Text>

                                {/* VIP comment */}
                                <div className={`${styles.mockupComment} ${styles.mockupVip}`}>
                                    <div className={styles.mockupAvatar}>
                                        <IconCrown size={22} stroke={2.3} color="#facc15" className={styles.crownShine} />
                                    </div>
                                    <div className={styles.mockupBody}>
                                        <Group gap={8} wrap="nowrap" mb={4}>
                                            <Text className={styles.mockupNameVip} fw={800} size="sm">Anónimo</Text>
                                            <span className={styles.mockupBadgeVip}>
                                                <IconCrown size={10} stroke={2.5} className={styles.crownShine} />
                                                VIP
                                            </span>
                                            <span className={styles.mockupPin}>
                                                <IconPin size={10} stroke={2.5} />
                                                Fijado
                                            </span>
                                        </Group>
                                        <Text size="sm" className={styles.mockupText}>
                                            Capítulo brutal. Necesitamos una S2 YA 🔥🔥
                                        </Text>
                                        <Group gap={6} mt={8}>
                                            <span className={styles.mockupReactionVip}>🔥 24</span>
                                            <span className={styles.mockupReactionVip}>👑 12</span>
                                            <span className={styles.mockupReactionVip}>💎 8</span>
                                        </Group>
                                    </div>
                                </div>

                                {/* Free comment */}
                                <div className={styles.mockupComment}>
                                    <div className={`${styles.mockupAvatar} ${styles.mockupAvatarFree}`}>
                                        <Text size="sm" fw={700}>A</Text>
                                    </div>
                                    <div className={styles.mockupBody}>
                                        <Group gap={8} mb={4}>
                                            <Text className={styles.mockupNameFree} fw={600} size="sm">Anónimo</Text>
                                        </Group>
                                        <Text size="sm" className={styles.mockupText}>
                                            Buen capítulo la verdad
                                        </Text>
                                        <Group gap={6} mt={8}>
                                            <span className={styles.mockupReactionFree}>👍 3</span>
                                        </Group>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* ══ FEATURES GRID ══ */}
                    <section>
                        <Stack gap={10} mb={32} align="center">
                            <Text tt="uppercase" size="sm" fw={800} className={styles.sectionEyebrow} style={{ letterSpacing: '0.15em' }}>Ventajas VIP</Text>
                            <Text fw={900} size="h1" className={styles.sectionTitle} ta="center">
                                Todo lo que desbloqueas
                            </Text>
                            <Text size="md" c="dimmed" ta="center" maw={520}>
                                Funciones diseñadas para que leas más, mejor y sin fricción.
                            </Text>
                        </Stack>

                        <SimpleGrid cols={{ base: 2, sm: 2, md: 3 }} spacing={{ base: 'sm', sm: 'md' }}>
                            {FEATURES.map((f, i) => (
                                <FeatureCard key={f.title} {...f} index={i} />
                            ))}
                        </SimpleGrid>
                    </section>

                    {/* ══ CTA FINAL ══ */}
                    <section className={styles.ctaFinal}>
                        <div className={styles.ctaFinalBorder} aria-hidden="true" />
                        <div className={styles.ctaFinalGlow} aria-hidden="true" />

                        <Stack align="center" gap="md" className={styles.ctaFinalContent}>
                            <div className={styles.ctaFinalCrown}>
                                <IconCrown size={46} stroke={2.3} color="#facc15" className={styles.crownShine} />
                            </div>
                            <Stack align="center" gap={8}>
                                <Text fw={800} className={styles.ctaFinalTitle} ta="center">
                                    Tu trono te espera
                                </Text>
                                <Text size="sm" className={styles.ctaFinalDesc} ta="center" maw={420}>
                                    Sé el primero en enterarte cuando el acceso VIP esté disponible.
                                    Lectura premium, sin interrupciones.
                                </Text>
                            </Stack>
                            <Group gap="md" wrap="wrap" justify="center" mt={6} className={styles.ctaFinalActions}>
                                <Button
                                    size="md"
                                    radius="xl"
                                    className={styles.ctaButton}
                                    leftSection={<IconCrown size={22} stroke={2.3} color="#facc15" className={styles.crownShine} />}
                                    styles={{ inner: { gap: '16px' } }}
                                    style={{ paddingInline: '36px', paddingBlock: '12px' }}
                                    onClick={() => startCheckout('30')}
                                    loading={checkoutBusy}
                                    disabled={alreadyVip}
                                >
                                    {alreadyVip ? 'Ya eres VIP' : 'Hazte VIP'}
                                </Button>
                                <Button
                                    size="md"
                                    radius="xl"
                                    variant="subtle"
                                    color="gray"
                                    component={Link}
                                    href="/biblioteca"
                                >
                                    Seguir leyendo gratis
                                </Button>
                            </Group>
                        </Stack>
                    </section>

                </Stack>
            </Container>
        </Box>
    );
}
