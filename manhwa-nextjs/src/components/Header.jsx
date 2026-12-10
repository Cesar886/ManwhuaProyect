'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  IconChevronDown,
  IconHome,
  IconTrophy,
  IconBooks,
  IconTrendingUp,
  IconMoon,
  IconSun,
  IconLogout,
  IconUser,
  IconFolders,
  IconDownload,
  IconBell,
  IconFlame,
  IconSearch,
  IconCrown,
  IconMessages,
} from '@tabler/icons-react';
import {
  Avatar,
  Group,
  Menu,
  Text,
  UnstyledButton,
  ActionIcon,
  TextInput,
  Badge,
  Stack,
  Button,
  Container,
  ThemeIcon,
  useMantineColorScheme,
  useComputedColorScheme,
  Box,
} from '@mantine/core';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '../contexts/AuthContext'
import { getStreak } from '../api/progress';
import { api } from '../api/client';
import { useLang } from '../hooks/useLang';
import { getLocalizedPath } from '../utils/i18nRoutes';
import styles from './Header.module.css';

function Header({ colorScheme, toggleColorScheme, lang: propLang }) {
  const [userMenuOpened, setUserMenuOpened] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [streakDays, setStreakDays] = useState(null);
  const [searchActive, setSearchActive] = useState(false);
  const [headerSearch, setHeaderSearch] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const headerRef = useRef(null);
  const unreadRequestRef = useRef(0);
  const router = useRouter();
  const { lang: detectedLang, t } = useLang();

  // Usar lang del prop o detectado
  const lang = propLang || detectedLang;

  // Tabs de navegación (dinámicas según idioma)
  const NAVIGATION_TABS = useMemo(() => [
    { label: t.common.home, icon: IconHome, value: 'home', path: getLocalizedPath('/home', lang) },
    { label: t.common.library, icon: IconBooks, value: 'library', path: getLocalizedPath(lang === 'en' ? '/library' : '/biblioteca', lang) },
    { label: t.common.wall, icon: IconMessages, value: 'wall', path: getLocalizedPath('/muro', lang) },
    { label: lang === 'en' ? 'Collections' : 'Colecciones', icon: IconFolders, value: 'collections', path: getLocalizedPath('/mis-colecciones', lang) },
    { label: 'Ranking', icon: IconTrophy, value: 'ranking', path: getLocalizedPath(lang === 'en' ? '/ranking' : '/ranking', lang) },
    // { label: t.common.profile, icon: IconUser, value: 'profile', path: getLocalizedPath('/perfil', lang) },
  ], [lang, t]);

  // Items del menú del usuario (dinámicos según idioma)
  const USER_MENU_ITEMS = useMemo(() => [
    { icon: IconUser, label: t.common.profile, color: 'blue', action: 'perfil' },
    { icon: IconBell, label: lang === 'en' ? 'Notifications' : 'Notificaciones', color: 'blue', action: 'notificaciones' },
    { icon: IconDownload, label: lang === 'en' ? 'My downloads' : 'Mis descargas', color: 'blue', action: 'mis_descargas' },
    { icon: IconCrown, label: 'VIP', color: 'yellow', action: 'vip' },
    { icon: IconLogout, label: t.common.logout, color: 'red', action: 'cerrar_sesion' },
  ], [t, lang]);

  // Calcular altura del header y establecer variable CSS
  useEffect(() => {
    setMounted(true);
    const headerElement = headerRef.current;
    if (!headerElement || typeof ResizeObserver === 'undefined') return;

    const resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const borderBox = entry.borderBoxSize;
      const height = borderBox?.[0]?.blockSize ?? borderBox?.blockSize ?? entry.contentRect.height;
      document.documentElement.style.setProperty('--header-height', `${height}px`);
      document.documentElement.style.setProperty('--header-height-mobile', `${height}px`);
    });

    resizeObserver.observe(headerElement);

    return () => {
      resizeObserver?.disconnect();
    };
  }, []);

  const pathname = usePathname();

  const mantineColor = useMantineColorScheme();
  const computedColorScheme = useComputedColorScheme();
  const activeColorScheme = colorScheme ?? computedColorScheme;
  const activeToggle = toggleColorScheme ?? mantineColor.toggleColorScheme;
  const isDark = activeColorScheme === 'dark';

  // Derivar pestaña activa
  const normalizedPath = (pathname || '').toLowerCase().replace(/\/+$/, '') || '/';
  const pathSegments = normalizedPath.split('/').filter(Boolean);
  const hasSegment = (segment) => pathSegments.includes(segment);

  // El detalle de una obra y sus capítulos forman parte del flujo de la
  // biblioteca, aunque no tengan literalmente `/biblioteca` en la URL.
  const derivedActiveTab = (hasSegment('biblioteca') || hasSegment('library') || hasSegment('manhwa')) ? 'library'
    : hasSegment('ranking') ? 'ranking'
    : (hasSegment('mis-colecciones') || hasSegment('my-collections')) ? 'collections'
    : (hasSegment('mangas') || hasSegment('manga')) ? 'manga'
      : (hasSegment('muro') || hasSegment('wall')) ? 'wall'
      : (hasSegment('perfil') || hasSegment('profile')) ? 'profile'
        : 'home';

  // usePathname() can differ between the server snapshot and the first
  // client render. Keep navigation stable until the component is mounted.
  const activeTab = mounted ? derivedActiveTab : 'home';

  const handleHeaderSearchSubmit = (event) => {
    event.preventDefault();
    const value = headerSearch.trim();
    const basePath = getLocalizedPath('/biblioteca', lang);

    if (!value) {
      router.push(basePath);
      return;
    }

    const params = new URLSearchParams();
    params.set('search', value);
    router.push(`${basePath}?${params.toString()}`);
  };

  // Usuario provisto por el contexto (puede ser null fuera del provider)
  const auth = useAuth() || {};
  const {
    user: authUser = null,
    sessionPreview = null,
    authStatus = 'loading',
    loading: authLoading = true,
    openLogin = () => { },
    doLogout = async () => { },
  } = auth;
  const isAuthLoading = authLoading || authStatus === 'loading';
  const visualUser = authUser || (isAuthLoading ? sessionPreview : null);
  const userId = authUser?.id;

  const refreshUnreadCount = useCallback(async () => {
    if (!userId) return;
    const requestId = ++unreadRequestRef.current;
    try {
      const result = await api.get('notifications', 'unread-count', { cache: false });
      if (requestId === unreadRequestRef.current) {
        setUnreadCount(Math.max(0, Number(result?.data?.count) || 0));
      }
    } catch {
      // Keep the last known count if the request temporarily fails.
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      unreadRequestRef.current += 1;
      setUnreadCount(0);
      return undefined;
    }
    void refreshUnreadCount();
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshUnreadCount(); };
    const onRead = () => void refreshUnreadCount();
    const timer = window.setInterval(onVisible, 60000);
    window.addEventListener('focus', onVisible);
    window.addEventListener('notifications:read', onRead);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unreadRequestRef.current += 1;
      window.clearInterval(timer);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('notifications:read', onRead);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, refreshUnreadCount]);

  const unreadDisplay = unreadCount > 99 ? '99+' : String(unreadCount);

  useEffect(() => {
    let isActive = true;

    if (!userId) {
      setStreakDays(null);
      return undefined;
    }

    const loadStreak = async () => {
      try {
        const data = await getStreak();
        if (isActive) {
          setStreakDays(Number(data?.streak) || 0);
        }
      } catch {
        if (isActive) {
          setStreakDays(0);
        }
      }
    };

    loadStreak();

    return () => {
      isActive = false;
    };
  }, [userId]);

  // Normalize user shape for UI
  const uiUser = useMemo(() => visualUser ? {
    id: visualUser.id || visualUser.userId || visualUser._id || null,
    displayName: visualUser.displayName || visualUser.display_name || visualUser.username || visualUser.name || (visualUser.id ? String(visualUser.id) : ''),
    email: visualUser.email || visualUser.mail || '',
    avatarUrl: visualUser.avatarUrl || visualUser.avatar_url || visualUser.avatar || null,
    createdAt: visualUser.createdAt || visualUser.created_at || null,
  } : null, [visualUser]);

  const memberSinceText = useMemo(() => {
    if (!uiUser?.createdAt) return null
    const created = new Date(uiUser.createdAt)
    if (isNaN(created.getTime())) return null
    const now = new Date()
    const diffMs = now - created
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))
    const th = t.header;
    if (diffDays < 1) return th.memberSinceToday
    if (diffDays === 1) return th.memberSinceYesterday
    if (diffDays < 30) return th.memberForDays.replace('{n}', diffDays)
    const diffMonths = Math.floor(diffDays / 30)
    if (diffMonths < 12) {
      const unit = diffMonths === 1 ? th.memberUnitMonth : th.memberUnitMonths
      return th.memberForMonthsTpl.replace('{n}', diffMonths).replace('{unit}', unit)
    }
    const diffYears = Math.floor(diffMonths / 12)
    const remainMonths = diffMonths % 12
    const yUnit = diffYears === 1 ? th.memberUnitYear : th.memberUnitYears
    if (remainMonths === 0) {
      return th.memberForYearsTpl.replace('{n}', diffYears).replace('{unit}', yUnit)
    }
    const mUnit = remainMonths === 1 ? th.memberUnitMonth : th.memberUnitMonths
    return th.memberForYearsMonthsTpl
      .replace('{y}', diffYears).replace('{yUnit}', yUnit)
      .replace('{m}', remainMonths).replace('{mUnit}', mUnit)
  }, [uiUser?.createdAt, t]);

  // Stable handler for user menu actions
  const handleUserAction = useMemo(() => ({
    perfil: () => router.push(getLocalizedPath(lang === 'en' ? '/profile' : '/perfil', lang)),
    // A document navigation lets the service worker return the saved page offline.
    mis_descargas: () => window.location.assign(lang === 'en' ? '/en/mis-descargas' : '/mis-descargas'),
    notificaciones: () => router.push(getLocalizedPath('/notificaciones', lang)),
    vip: () => router.push(getLocalizedPath('/vip', lang)),
    cerrar_sesion: async () => {
      try { await doLogout(); } catch (e) { console.warn('Logout failed', e); }
      router.push(getLocalizedPath('/home', lang));
    },
  }), [router, doLogout, lang]);

  return (
    <>
      <Box
        ref={headerRef}
        className={styles.header}
      >
        {/* Main Header Section (2 niveles) */}
        <Container size="lg" py="xs" className={styles.headerContainer}>
          {/* Nivel superior: Logo a la izquierda, Notificaciones / Tema / Usuario a la derecha */}
          <Group justify="space-between" align="center" wrap="nowrap" maw="100%" mx="auto" w="100%">
            {/* Logo */}
            <UnstyledButton
              component={Link}
              href={getLocalizedPath('/home', lang)}
              className={styles.logoGroup}
              style={{ minWidth: 0, flex: '0 1 auto' }}
              aria-label={t.header.goToHome}
            >
              <Group gap="sm" className={styles.logoGroup} style={{ minWidth: 0, flex: '0 1 auto' }}>
                <Image
                  src="/logo-96.webp"
                  alt={t.header.logoAlt}
                  width={40}
                  height={40}
                  className={styles.logoImage}
                  priority
                />
                <div className={styles.logoTextContainer}>
                  <Text fw={700} className={styles.logoText}>
                    <span className={styles.logoGradient}>Manhwa</span>
                    <span className={styles.logoSecondary}> Imperial</span>
                  </Text>
                  <Text size="xs" className={styles.logoSubtext}>
                    BY IA IMPERIAL
                  </Text>
                </div>
              </Group>
            </UnstyledButton>

            {/* Right: Solo Notificaciones, Tema y Usuario */}
            <Group gap="xs" wrap="nowrap" style={{ flex: '0 0 auto' }}>
              {streakDays !== null && (
                <Group gap={4} wrap="nowrap" className={styles.streakChip}>
                  <IconFlame size={13} stroke={2} className={styles.streakChipIcon} />
                  <Text size="xs" fw={700} className={styles.streakChipText}>{streakDays}</Text>
                </Group>
              )}

              {/* Theme Toggle */}
              {
                /* Use provided colorScheme/toggleColorScheme if passed from parent (App).
                   Otherwise fall back to Mantine hook so Header works standalone. */
              }
              <ActionIcon
                variant="subtle"
                size="lg"
                radius="xl"
                className={styles.themeToggleBtn}
                onClick={() => {
                  if (typeof activeToggle === 'function') activeToggle();
                }}
                aria-label={mounted
                  ? (activeColorScheme === 'dark' ? t.header.switchLightTheme : t.header.switchDarkTheme)
                  : t.header.switchTheme}
              >
                {/* Renderizar icono solo después del montaje para evitar hydration mismatch */}
                {mounted ? (
                  activeColorScheme === 'dark' ? (
                    <IconSun size={18} stroke={1.8} />
                  ) : (
                    <IconMoon size={18} stroke={1.8} />
                  )
                ) : (
                  <IconMoon size={18} stroke={1.8} />
                )}
              </ActionIcon>

              {/* User Menu (muestra Menu si hay usuario, sino botón de login) */}
              {isAuthLoading ? (
                <div className={styles.authLoading} aria-label={t.header.loading || 'Cargando sesión'}>
                  {uiUser ? (
                    <Avatar
                      src={uiUser.avatarUrl}
                      name={uiUser.displayName || 'Usuario'}
                      color="initials"
                      radius="xl"
                      size={30}
                      style={{ border: '2px solid var(--accent-cyan-0-25)' }}
                    />
                  ) : <span className={styles.authSkeleton} aria-hidden="true" />}
                </div>
              ) : uiUser ? (
                <Menu
                  width={300}
                  position="bottom-end"
                  offset={8}
                  transitionProps={{ transition: 'scale-y', duration: 200 }}
                  onClose={() => setUserMenuOpened(false)}
                  onOpen={() => { setUserMenuOpened(true); void refreshUnreadCount(); }}
                  withinPortal
                  shadow="xl"
                  classNames={{ dropdown: styles.userMenuDropdown }}
                >
                  <Menu.Target>
                    <UnstyledButton
                      className={`${styles.userMenuButton} ${userMenuOpened ? styles.userMenuButtonActive : ''}`}
                      aria-label={lang === 'en'
                        ? `${uiUser.displayName}, ${unreadCount} unread notifications. Open account menu`
                        : `${uiUser.displayName}, ${unreadCount} notificaciones sin leer. Abrir menú de cuenta`}
                    >
                      <Group gap={6} wrap="nowrap">
                        <span className={styles.avatarWrap}>
                          <Avatar
                            src={uiUser.avatarUrl}
                            name={uiUser.displayName || 'Usuario'}
                            color="initials"
                            allowedInitialsColors={['blue', 'red', 'cyan', 'indigo', 'pink', 'violet']}
                            radius="xl"
                            size={30}
                            style={{
                              border: '2px solid var(--accent-cyan-0-25)',
                              boxShadow: '0 3px 10px rgba(0, 0, 0, 0.08)'
                            }}
                          />
                          {unreadCount > 0 && <span className={styles.mobileUnreadBadge} aria-hidden="true">{unreadDisplay}</span>}
                        </span>
                        <Stack gap={2} className={styles.userInfo}>
                          <Group gap={4}>
                            <Text fw={600} size="sm">
                              {uiUser.displayName}
                            </Text>
                            {unreadCount > 0 && <span className={styles.unreadBadge} aria-label={lang === 'en' ? `${unreadCount} unread notifications` : `${unreadCount} notificaciones sin leer`}>{unreadDisplay}</span>}
                          </Group>
                          <Text size="xs" c="dimmed">
                            {uiUser.email}
                          </Text>
                        </Stack>
                        <IconChevronDown
                          size={16}
                          stroke={1.5}
                          className={styles.hideOnMobile}
                          style={{
                            transition: 'transform 0.3s ease',
                            transform: userMenuOpened ? 'rotate(180deg)' : 'rotate(0deg)',
                          }}
                        />
                      </Group>
                    </UnstyledButton>
                  </Menu.Target>

                  <Menu.Dropdown>
                    <Stack gap={0}>
                      {/* User Info Preview */}
                      <Box p="lg" className={styles.userInfoSection}>
                        <Group justify="space-between" mb="xs">
                          <div>
                            <Text fw={600} size="sm">
                              {uiUser.displayName}
                            </Text>
                            <Text size="xs" c="dimmed">
                              {uiUser.email}
                            </Text>
                          </div>
                          {unreadCount > 0 && <Badge size="sm" color="cyan">{unreadDisplay} {lang === 'en' ? 'new' : 'nuevas'}</Badge>}
                        </Group>
                        {memberSinceText && (
                          <Text size="xs" c="dimmed">
                            {memberSinceText}
                          </Text>
                        )}
                      </Box>

                      <Menu.Divider />

                      {/* Menu Items */}
                      {USER_MENU_ITEMS.map((item) => {
                        const ItemIcon = item.icon;
                        const isVIP = item.action === 'vip';
                        return (
                          <div key={item.label}>
                            <Menu.Item
                              leftSection={
                                <ThemeIcon
                                  size="lg"
                                  variant="light"
                                  color={item.color}
                                  radius="md"
                                  className={styles.menuItemIcon}
                                >
                                  <ItemIcon size={18} />
                                </ThemeIcon>
                              }
                              onClick={handleUserAction[item.action] || (() => router.push('/'))}
                              className={`${styles.menuItem} ${isVIP ? styles.menuItemVip : ''} ${item.color === 'red' ? styles.menuItemDanger : ''}`}
                            >
                              <Group justify="space-between" w="100%" gap="md">
                                <span>{item.label}</span>
                                {item.action === 'notificaciones' && unreadCount > 0 && <span className={styles.menuUnreadBadge}>{unreadDisplay}</span>}
                                {isVIP && <Badge size="sm" variant="light" color="yellow">Premium</Badge>}
                              </Group>
                            </Menu.Item>
                            {item.divider && <Menu.Divider />}
                          </div>
                        );
                      })}
                    </Stack>
                  </Menu.Dropdown>
                </Menu>
              ) : (
                <Button
                  size="sm"
                  radius="xl"
                  className={styles.loginButton}
                  onClick={() => openLogin()}
                >
                  <IconUser size={16} stroke={2} style={{ marginRight: 6 }} />
                  {t.header.login}
                </Button>
              )}
            </Group>

            {/* Mobile: las pestañas se muestran directamente (sin burger) */}
          </Group>

          {/* Nivel inferior: navegación */}
          <Group align="center" wrap="nowrap" className={styles.bottomNavRow}>
            <Group gap={0} className={styles.tabsList}>
              {NAVIGATION_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.value;
                return (
                  <UnstyledButton
                    component={Link}
                    href={tab.path}
                    key={tab.value}
                    className={`${styles.tab} ${isActive ? styles.tabActive : ''}`}
                    data-active={isActive ? 'true' : 'false'}
                    aria-label={tab.label}
                  >
                    <Group gap={6} style={{ alignItems: 'center' }}>
                      <Icon size={18} stroke={1.8} />
                      <Text
                        fw={500}
                        size="sm"
                        className={
                          isActive
                            ? undefined
                            : styles['button-text']
                        }
                      >
                        {tab.label}
                      </Text>
                    </Group>
                  </UnstyledButton>
                );
              })}
            </Group>

            <ActionIcon
              variant="subtle"
              size="lg"
              radius="xl"
              className={`${styles.searchToggleBtn} ${searchActive ? styles.searchToggleBtnActive : ''}`}
              onClick={() => {
                const closing = searchActive;
                setSearchActive((prev) => !prev);
                if (closing) {
                  setHeaderSearch('');
                  const basePath = getLocalizedPath('/biblioteca', lang);
                  if (pathname?.startsWith(basePath) || pathname?.includes('/biblioteca') || pathname?.includes('/library')) {
                    router.push(basePath);
                  }
                }
              }}
              aria-label={lang === 'en' ? 'Toggle search bar' : 'Mostrar u ocultar buscador'}
              title={lang === 'en' ? 'Toggle search bar' : 'Mostrar u ocultar buscador'}
              aria-pressed={searchActive}
            >
              <IconSearch size={18} stroke={1.8} />
            </ActionIcon>
          </Group>

          {searchActive && (
            <form className={styles.headerSearchForm} onSubmit={handleHeaderSearchSubmit}>
              <div className={styles.headerSearchOuter}>
                <TextInput
                  value={headerSearch}
                  onChange={(event) => setHeaderSearch(event.currentTarget.value)}
                  placeholder={lang === 'en' ? 'Search title or synopsis in library...' : 'Buscar titulo o sinopsis en biblioteca...'}
                  leftSection={null}
                  leftSectionWidth={0}
                  rightSection={<span className={styles.headerSearchHint}>ENTER</span>}
                  rightSectionWidth={60}
                  radius="md"
                  size="md"
                  classNames={{
                    input: styles.headerSearchInput,
                    section: styles.headerSearchSection,
                  }}
                  aria-label={lang === 'en' ? 'Search in library' : 'Buscar en biblioteca'}
                  autoFocus
                />
              </div>
            </form>
          )}
        </Container>
      </Box>

      {/* Navegación visible en móvil — no se usa Drawer */}
    </>
  );
}

export default React.memo(Header);
