"use client";

import { useState, useEffect, useRef, useLayoutEffect, useCallback } from 'react'
import logger from '../utils/logger'
import { Group, Text, Avatar, Button, Menu, ActionIcon, Modal, Checkbox, Textarea, Loader, Badge, Stack, Card, TextInput, Tooltip, Popover, SimpleGrid } from '@mantine/core'
import { IconMessage, IconSend, IconCheck, IconAlertCircle, IconThumbUp, IconThumbDown, IconEye, IconEyeOff, IconDotsVertical, IconChartBar, IconPlus, IconX, IconSparkles, IconTrendingUp, IconHistory, IconChevronLeft, IconChevronRight, IconChevronsLeft, IconChevronsRight, IconBook, IconSword, IconShield, IconCrown, IconEdit, IconTrash, IconFlag } from '@tabler/icons-react'
import api from '../api/client'
import { endpoint } from '../config'
import UserBadges, { selectTopBadges } from './UserBadges'
import VipBadge from './VipBadge'
import styles from './VipComment.module.css'
import { getLevelInfo, LEVEL_CONFIG } from '../utils/xpSystem'
import { useSpaces } from '../hooks/useSpaces'
import { normalizeImageUrl } from '../utils/imageUtils'

const LEVEL_ICONS = { IconBook, IconSword, IconShield, IconCrown }
const PRODUCTION_API_BASE = String(process.env.NEXT_PUBLIC_API_URL_PROD || '').replace(/\/+$/, '')
const COMMENT_EMOJIS = [
  { emoji: '❤️', label: 'Me encanta' },
  { emoji: '😂', label: 'Me divierte' },
  { emoji: '🤯', label: 'Me sorprende' },
  { emoji: '🫶', label: 'Me importa' },
  { emoji: '🙃', label: 'Mmmm' },
  { emoji: '🫪', label: 'Cara Distorsionada' },
]

function CommentReactionEmoji({ emoji, size = 20 }) {
  if (emoji === '🫪') {
    return <img src="/emojis/distorted-face.svg" width={size} height={size} alt="" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }} />
  }
  return emoji
}

const getAvatarUrl = (person) => (
  person?.avatarUrl ?? person?.avatar_url ?? person?.avatar ?? null
)

const getProfileUrl = (person, fallbackUsername) => {
  const profileUsername = person?.username || fallbackUsername
  return profileUsername ? `/users/${encodeURIComponent(profileUsername)}` : null
}

const getRecommendedSeriesCovers = (series) => {
  const covers = [
    series?.coverUrl,
    series?.cover_url,
    series?.cover,
    series?.image,
    series?.coverUrlWeb,
    series?.cover_url_web,
    series?.coverUrlTmo,
    series?.cover_url_tmo,
    series?.coverUrlOni,
    series?.cover_url_oni
  ].filter((value) => {
    if (!value) return false
    const normalized = String(value).trim()
    return normalized && !['undefined', 'null', 'false', '0'].includes(normalized)
  })

  return [...new Set(covers.map((cover) => String(cover).trim()))]
}

const getRecommendedSeriesCover = (series) => getRecommendedSeriesCovers(series)[0] || null

const normalizeSeriesTitle = (title) => String(title || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim()

const normalizeRecommendedSeries = (series) => {
  if (!series) return null
  const coverUrl = getRecommendedSeriesCover(series)
  return { ...series, coverUrl }
}

function ProfileAvatar({ person, fallbackUsername, profileLabel, ...avatarProps }) {
  const avatar = <Avatar {...avatarProps} />
  const profileUrl = getProfileUrl(person, fallbackUsername)

  if (!profileUrl) return avatar

  return (
    <a
      href={profileUrl}
      aria-label={profileLabel || `Ver perfil de ${person?.displayName || person?.username || fallbackUsername || 'usuario'}`}
      title={profileLabel || `Ver perfil de ${person?.displayName || person?.username || fallbackUsername || 'usuario'}`}
      style={{ display: 'inline-flex', borderRadius: '999px', textDecoration: 'none', flexShrink: 0 }}
    >
      {avatar}
    </a>
  )
}

function CommentActionsMenu({ canEdit, canDelete, onEdit, onDelete, onReport, compact = false }) {
  return (
    <Menu
      withinPortal
      position="bottom-end"
      placement="end"
      width={compact ? 172 : 184}
      offset={6}
      styles={{
        dropdown: {
          padding: 6,
          borderRadius: 12,
          border: '1px solid var(--border-color-subtle)',
          background: 'var(--card-bg-solid)',
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.18)',
        },
        item: {
          minHeight: 36,
          borderRadius: 8,
          fontSize: compact ? 12 : 13,
          fontWeight: 600,
        },
      }}
    >
      <Menu.Target>
        <ActionIcon
          size={compact ? 'xs' : 'sm'}
          aria-label="Opciones del comentario"
          variant="subtle"
          radius="xl"
          style={{ color: 'var(--dimmed-text)', transition: 'color 150ms ease, background 150ms ease' }}
        >
          <IconDotsVertical size={compact ? 14 : 17} stroke={1.8} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {canEdit && (
          <Menu.Item leftSection={<IconEdit size={15} stroke={1.8} />} onClick={onEdit}>
            Editar
          </Menu.Item>
        )}
        {canDelete && (
          <Menu.Item color="red" leftSection={<IconTrash size={15} stroke={1.8} />} onClick={onDelete}>
            Eliminar
          </Menu.Item>
        )}
        <Menu.Item leftSection={<IconFlag size={15} stroke={1.8} />} onClick={onReport}>
          Reportar
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

function ShowcaseEditor({ settings = {}, reactions = {}, userStats = {}, onPreview, onSave }) {
  const [opened, setOpened] = useState(false)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const badgeOptions = selectTopBadges(userStats, Number.MAX_SAFE_INTEGER)
  const options = [
    { key: 'like', label: 'Me gusta', icon: <IconThumbUp size={16} /> },
    { key: 'dislike', label: 'No me gusta', icon: <IconThumbDown size={16} /> },
    ...COMMENT_EMOJIS.map(({ emoji, label }) => ({ key: emoji, label, icon: <CommentReactionEmoji emoji={emoji} size={17} /> })),
  ]

  const createDraft = () => ({
    ...settings,
    hiddenBadgeIds: Array.isArray(settings.hiddenBadgeIds) ? settings.hiddenBadgeIds : [],
    reactions: { ...reactions },
  })
  const openEditor = () => {
    const next = createDraft()
    setDraft(next)
    onPreview?.(next)
    setOpened(true)
  }
  const updateDraft = (patch) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    onPreview?.(next)
  }
  const closeEditor = () => {
    setOpened(false)
    setDraft(null)
    onPreview?.(null)
  }
  const saveEditor = async () => {
    setSaving(true)
    try {
      await onSave?.(draft)
      setOpened(false)
      setDraft(null)
      onPreview?.(null)
    } catch {
      // The page reports save errors and keeps the editor open for another attempt.
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
    <ActionIcon
      size="sm"
      aria-label="Personalizar comentario destacado"
      title="Personalizar comentario destacado"
      variant="subtle"
      radius="xl"
      onClick={openEditor}
      style={{ color: 'var(--dimmed-text)', background: 'var(--subtle-bg)' }}
    >
      <IconDotsVertical size={17} stroke={1.8} />
    </ActionIcon>
    <Modal
      opened={opened}
      onClose={closeEditor}
      title={<Group gap={9}><span className={styles.showcaseEditorCrown}><IconCrown size={17} /></span><span>Personaliza tu comentario</span></Group>}
      centered
      size="lg"
      radius="xl"
      overlayProps={{ backgroundOpacity: 0.58, blur: 5 }}
      styles={{ content: { border: '1px solid rgba(168,85,247,.3)', boxShadow: '0 24px 80px rgba(31,16,55,.28)' }, header: { borderBottom: '1px solid var(--border-color-subtle)', padding: '18px 22px' }, body: { padding: 22 } }}
    >
      {draft && <Stack gap="lg">
        <Text size="sm" c="dimmed">Dale tu estilo a la tarjeta que se muestra en tu perfil.</Text>

        <div className={styles.showcaseEditorSection}>
          <Group justify="space-between" mb="sm"><Text fw={700} size="sm">Insignias visibles</Text><Text size="xs" c="dimmed">Desmarca las que quieras ocultar</Text></Group>
          {badgeOptions.length ? <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
            {badgeOptions.map((badge) => {
              const checked = !draft.hiddenBadgeIds.includes(badge.id)
              return <Checkbox key={badge.id} label={badge.label || badge.id} styles={{ label: { paddingLeft: 8 } }} checked={checked} onChange={(event) => updateDraft({ hiddenBadgeIds: event.currentTarget.checked ? draft.hiddenBadgeIds.filter(id => id !== badge.id) : [...draft.hiddenBadgeIds, badge.id] })} />
            })}
          </SimpleGrid> : <Text size="sm" c="dimmed">Aún no tienes insignias desbloqueadas para mostrar.</Text>}
        </div>

        <div className={styles.showcaseEditorSection}>
          <Group justify="space-between" mb="sm"><Text fw={700} size="sm">Reacciones de exhibición</Text><Text size="xs" c="dimmed">Máximo 99 por tipo</Text></Group>
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
            {options.map(({ key, label, icon }) => {
              const count = Math.min(99, Math.max(0, Number(draft.reactions?.[key]) || 0))
              return <Group key={key} justify="space-between" wrap="nowrap" className={styles.showcaseReactionControl}>
                <Group gap={8} wrap="nowrap">{icon}<Text size="xs">{label}</Text></Group>
                <Group gap={8} wrap="nowrap">
                  <ActionIcon size="sm" variant="light" radius="xl" aria-label={`Quitar una reacción ${label}`} disabled={count === 0} onClick={() => updateDraft({ reactions: { ...draft.reactions, [key]: count - 1 } })}>−</ActionIcon>
                  <Text size="sm" fw={700} ta="center" style={{ minWidth: 20 }}>{count}</Text>
                  <ActionIcon size="sm" variant="light" radius="xl" aria-label={`Agregar una reacción ${label}`} disabled={count >= 99} onClick={() => updateDraft({ reactions: { ...draft.reactions, [key]: count + 1 } })}>+</ActionIcon>
                </Group>
              </Group>
            })}
          </SimpleGrid>
        </div>

        <Group justify="flex-end" mt="xs">
          <Button variant="subtle" color="gray" onClick={closeEditor}>Cancelar</Button>
          <Button loading={saving} onClick={saveEditor} leftSection={<IconCheck size={16} />} className={styles.showcaseEditorSave}>Guardar cambios</Button>
        </Group>
      </Stack>}
    </Modal>
    </>
  )
}

function LevelBadge({ experience }) {
  const [opened, setOpened] = useState(false)
  const closeTimer = useRef(null)
  const levelInfo = getLevelInfo(experience || 0)
  const IconComponent = LEVEL_ICONS[levelInfo.icon]
  if (!IconComponent) return null

  const colorMap = {
    gray:   { text: '#6b6e73', bg: 'rgba(144,146,150,0.18)', border: 'rgba(144,146,150,0.4)' },
    cyan:   { text: '#15aabf', bg: 'rgba(34,184,207,0.15)',  border: 'rgba(34,184,207,0.35)'  },
    violet: { text: '#9775fa', bg: 'rgba(177,151,252,0.15)', border: 'rgba(177,151,252,0.35)' },
    yellow: { text: '#f59f00', bg: 'rgba(255,212,59,0.18)',  border: 'rgba(255,212,59,0.4)'   }
  }
  const colors = colorMap[levelInfo.color] || colorMap.gray

  const open = () => { clearTimeout(closeTimer.current); setOpened(true) }
  const scheduleClose = () => { closeTimer.current = setTimeout(() => setOpened(false), 200) }

  return (
    <Popover opened={opened} onChange={setOpened} withArrow withinPortal position="bottom" width={200}>
      <Popover.Target>
        <span
          onMouseEnter={open}
          onMouseLeave={scheduleClose}
          onClick={() => setOpened(o => !o)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            padding: 3,
            borderRadius: 6,
            background: colors.bg,
            border: `1px solid ${colors.border}`,
            cursor: 'pointer',
            flexShrink: 0,
            verticalAlign: 'middle'
          }}
        >
          <IconComponent size={13} style={{ color: colors.text, display: 'block' }} />
        </span>
      </Popover.Target>
      <Popover.Dropdown style={{ padding: '10px 14px' }} onMouseEnter={open} onMouseLeave={scheduleClose}>
        <Text fw={700} size="sm" style={{ color: colors.text }}>{levelInfo.name}</Text>
        <Text size="xs" c="dimmed" mt={2}>
          {levelInfo.level === 1
            ? 'Nivel inicial de todo lector'
            : `Logro desbloqueado al alcanzar ${levelInfo.minXp.toLocaleString('es-ES')} XP`}
        </Text>
        <a
          href="/perfil#nivel-usuario"
          style={{
            display: 'inline-block',
            marginTop: 8,
            fontSize: 12,
            color: colors.text,
            textDecoration: 'underline',
            fontWeight: 600
          }}
          onClick={() => setOpened(false)}
        >
          Ver más
        </a>
      </Popover.Dropdown>
    </Popover>
  )
}

// Componente de Paginación personalizado para evitar conflictos con Next.js 15
function CustomPagination({ value, onChange, total, size = "sm" }) {
  const getVisiblePages = () => {
    const pages = [];
    const showPages = 5;
    let start = Math.max(1, value - Math.floor(showPages / 2));
    let end = Math.min(total, start + showPages - 1);
    
    if (end - start + 1 < showPages) {
      start = Math.max(1, end - showPages + 1);
    }
    
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
  };

  const btnSize = size === "sm" ? 32 : 36;

  const buttonStyle = (isActive) => ({
    minWidth: btnSize,
    height: btnSize,
    borderRadius: '50%',
    border: isActive ? 'none' : '1px solid var(--border-color-subtle)',
    cursor: 'pointer',
    fontWeight: isActive ? 600 : 400,
    fontSize: size === "sm" ? '0.8rem' : '0.9rem',
    backgroundColor: isActive ? 'rgb(var(--accent-cyan))' : 'transparent',
    color: isActive ? 'white' : 'var(--text-color)',
    boxShadow: isActive ? '0 2px 8px var(--accent-cyan-0-3)' : 'none',
    transition: 'all 0.2s ease',
  });

  const navButtonStyle = (disabled) => ({
    minWidth: btnSize,
    height: btnSize,
    borderRadius: '50%',
    border: '1px solid var(--border-color-subtle)',
    cursor: disabled ? 'not-allowed' : 'pointer',
    backgroundColor: 'transparent',
    color: disabled ? 'var(--mantine-color-gray-6)' : 'var(--text-color)',
    opacity: disabled ? 0.5 : 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'all 0.2s ease',
  });

  return (
    <Group gap={4}>
      <button
        style={navButtonStyle(value === 1)}
        onClick={() => value > 1 && onChange(1)}
        disabled={value === 1}
        aria-label="Primera página"
      >
        <IconChevronsLeft size={16} />
      </button>
      <button
        style={navButtonStyle(value === 1)}
        onClick={() => value > 1 && onChange(value - 1)}
        disabled={value === 1}
        aria-label="Página anterior"
      >
        <IconChevronLeft size={16} />
      </button>
      
      {getVisiblePages().map((page) => (
        <button
          key={page}
          style={buttonStyle(page === value)}
          onClick={() => onChange(page)}
          aria-label={`Página ${page}`}
          aria-current={page === value ? 'page' : undefined}
        >
          {page}
        </button>
      ))}
      
      <button
        style={navButtonStyle(value === total)}
        onClick={() => value < total && onChange(value + 1)}
        disabled={value === total}
        aria-label="Página siguiente"
      >
        <IconChevronRight size={16} />
      </button>
      <button
        style={navButtonStyle(value === total)}
        onClick={() => value < total && onChange(total)}
        disabled={value === total}
        aria-label="Última página"
      >
        <IconChevronsRight size={16} />
      </button>
    </Group>
  );
}

// Formatea fechas de forma relativa según idioma
const formatTimeAgo = (input, lang = 'es') => {
  try {
    const date = new Date(input)
    const seconds = Math.floor((Date.now() - date.getTime()) / 1000)
    if (Math.abs(seconds) < 5) return lang === 'en' ? 'now' : 'ahora'

    const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
    const thresholds = [
      { unit: 'year', seconds: 31536000 },
      { unit: 'month', seconds: 2592000 },
      { unit: 'week', seconds: 604800 },
      { unit: 'day', seconds: 86400 },
      { unit: 'hour', seconds: 3600 },
      { unit: 'minute', seconds: 60 },
      { unit: 'second', seconds: 1 }
    ]

    for (const t of thresholds) {
      if (Math.abs(seconds) >= t.seconds) {
        const value = Math.round(seconds / t.seconds)
        return rtf.format(-value, t.unit)
      }
    }

    return ''
  } catch {
    return ''
  }
}

/**
 * Construye el author para el optimistic update usando la respuesta del servidor.
 * Si el servidor devuelve author con badge stats, los usa; si no, cae al fallback del user.
 */
const buildOptimisticAuthor = (createdAuthor, fallbackUser) => {
  const base = createdAuthor || {}
  return {
    id: base.id ?? fallbackUser?.id ?? null,
    username: base.username ?? fallbackUser?.username ?? null,
    displayName: base.displayName ?? fallbackUser?.displayName ?? fallbackUser?.username ?? null,
    avatarUrl: getAvatarUrl(base) ?? getAvatarUrl(fallbackUser),
    role: base.role ?? fallbackUser?.role ?? null,
    isPremium: base.isPremium ?? fallbackUser?.isPremium ?? false,
    experience: base.experience ?? fallbackUser?.experience ?? 0,
    streak: base.streak ?? 0,
    totalChapters: base.totalChapters ?? 0,
    comments: base.comments ?? 0,
    nightReads: base.nightReads ?? 0,
    maxChaptersPerHour: base.maxChaptersPerHour ?? 0,
  }
}

// Normalizar objeto de comentario recibido desde la API
const normalizeApiComment = (c) => {
  if (!c || typeof c !== 'object') return c
  const id = c.id ?? c._id ?? null
  const likesCount = (typeof c.likesCount !== 'undefined') ? c.likesCount : (typeof c.likes !== 'undefined' ? c.likes : (c.likes_count ?? 0))
  const dislikesCount = (typeof c.dislikesCount !== 'undefined') ? c.dislikesCount : (typeof c.dislikes !== 'undefined' ? c.dislikes : (c.dislikes_count ?? 0))
  const replies = Array.isArray(c.replies) ? c.replies.map(normalizeApiComment) : c.replies
  const author = c.author || (c.username || c.user ? {
    username: c.username || (c.user && c.user.username),
    displayName: c.displayName || c.display_name || (c.user && c.user.displayName),
    id: c.userId || c.user_id || (c.user && c.user.id),
    avatarUrl: c.avatarUrl || c.avatar_url || c.avatar || (c.user && getAvatarUrl(c.user))
  } : null)

  return {
    ...c,
    id,
    likesCount: Number(likesCount || 0),
    dislikesCount: Number(dislikesCount || 0),
    replies,
    author: author
      ? { ...author, avatarUrl: getAvatarUrl(author) }
      : author
  }
}

const COMMENT_TARGET_TYPES = new Set(['series', 'chapter', 'collection', 'request', 'wall'])

// series.type describe el formato de la obra (manhwa, etc.), no el
// tipo de destino aceptado por /api/comments.
const resolveCommentTarget = (detailRequest) => {
  if (!detailRequest || typeof detailRequest !== 'object') return null
  const explicitType = String(detailRequest.targetType || '').toLowerCase()
  const legacyType = String(detailRequest.type || '').toLowerCase()
  const targetType = COMMENT_TARGET_TYPES.has(explicitType)
    ? explicitType
    : (COMMENT_TARGET_TYPES.has(legacyType) ? legacyType : (detailRequest.slug ? 'series' : 'request'))

  return {
    targetType,
    targetId: detailRequest.targetId || detailRequest.id || null,
    slug: detailRequest.slug || null,
    seriesSlug: detailRequest.seriesSlug || detailRequest.slug || null,
    chapterSlug: detailRequest.chapterSlug || detailRequest.chapter?.slug || null,
  }
}

// Ordenamiento con "Boost Temporal":
// - Comentarios con edad < BOOST_MINUTES permanecen arriba (ordenados por fecha)
// - Después de la ventana, orden por score (likes - dislikes), luego likes, luego fecha
const hybridSortComments = (arr, BOOST_MINUTES = 10) => {
  if (!Array.isArray(arr)) return arr
  const BOOST_MS = Number(BOOST_MINUTES || 10) * 60 * 1000
  const now = Date.now()
  const getLikes = (x) => Number(x?.likesCount || x?.likes || 0)
  const getDislikes = (x) => Number(x?.dislikesCount || x?.dislikes || 0)
  const score = (x) => (getLikes(x) - getDislikes(x))
  const getCreatedAt = (x) => {
    const t = x && (x.createdAt || x.created_at || x.created_at_time)
    const n = new Date(t || 0).getTime()
    return Number.isFinite(n) ? n : 0
  }

  const isBoosted = (x) => {
    try {
      const ta = getCreatedAt(x)
      if (!ta) return false
      return (now - ta) < BOOST_MS
    } catch { return false }
  }

  const cmp = (a, b) => {
    const aBoost = isBoosted(a)
    const bBoost = isBoosted(b)
    if (aBoost && bBoost) {
      // ambos en ventana: ordenar por fecha reciente
      const ta = getCreatedAt(a)
      const tb = getCreatedAt(b)
      return tb - ta
    }
    if (aBoost && !bBoost) return -1
    if (!aBoost && bBoost) return 1

    // fuera de la ventana: ordenar por score, luego likes, luego fecha
    const sa = score(a)
    const sb = score(b)
    if (sa !== sb) return sb - sa
    const la = getLikes(a)
    const lb = getLikes(b)
    if (la !== lb) return lb - la
    const ta = getCreatedAt(a)
    const tb = getCreatedAt(b)
    return tb - ta
  }

  const recurse = (list) => {
    return (list || []).slice().sort(cmp).map(item => {
      const next = { ...(item || {}) }
      if (Array.isArray(next.replies)) next.replies = recurse(next.replies)
      return next
    })
  }

  return recurse(arr)
}


// `showcase` alimenta el mismo listado/tarjeta que el flujo interactivo, sin cargar el hilo ni montar controles de escritura.
export default function Comentarios({ detailRequest, openLogin, user, maxReplyDepth = 2, boostMinutes = 10, username, lang = 'es', variant, mode = 'interactive', showcaseComment = null, showcaseReactions = {}, showcaseSettings = {}, canEditShowcase = false, onShowcasePreview, onShowcaseSave }) {
  const isShowcase = mode === 'showcase'
  const isWall = variant === 'wall' || resolveCommentTarget(detailRequest)?.targetType === 'wall'
  const currentUserId = user?.id ?? user?._id ?? user?.userId
  const currentUserAvatar = getAvatarUrl(user)
  const { series: catalogSeries = [] } = useSpaces({ enabled: !isShowcase })
  const getCommentAvatar = (author) => {
    const authorId = author?.id ?? author?._id ?? author?.userId
    const isCurrentUser = currentUserId && authorId
      ? String(currentUserId) === String(authorId)
      : Boolean(user?.username && author?.username && user.username === author.username)
    return isCurrentUser ? currentUserAvatar : getAvatarUrl(author)
  }
  const [commentText, setCommentText] = useState('')
  const [recommendedSeries, setRecommendedSeries] = useState(null)
  const [seriesPickerOpen, setSeriesPickerOpen] = useState(false)
  const [seriesPickerTarget, setSeriesPickerTarget] = useState(null)
  const [seriesSearch, setSeriesSearch] = useState('')
  const [seriesResults, setSeriesResults] = useState([])
  const [seriesSearching, setSeriesSearching] = useState(false)
  const [commentSubmitting, setCommentSubmitting] = useState(false)
  const [commentSuccess, setCommentSuccess] = useState(false)
  const [commentError, setCommentError] = useState('')
  const commentInputRef = useRef(null)
  const commentsContainerRef = useRef(null)
  const wallComposerRef = useRef(null)
  const [wallComposerHeight, setWallComposerHeight] = useState(96)
  const [wallKeyboardOffset, setWallKeyboardOffset] = useState(0)
  const processedCommentIdsRef = useRef(new Set())
  // Evitar envíos duplicados por doble click o reintentos simultáneos
  const pendingPostsRef = useRef(new Set())
  const maybeSortCommentsRef = useRef(null)
  const fetchTargetCommentsRef = useRef(null)
  const maybeSortComments = (arr) => {
    try {
      if (!Array.isArray(arr)) return arr
      return hybridSortComments(arr, Number(boostMinutes || 10))
    } catch {
      return arr
    }
  }
  maybeSortCommentsRef.current = maybeSortComments
  const sortWallComments = (arr) => {
    if (!Array.isArray(arr)) return arr
    return arr.slice().sort((a, b) => new Date(a?.createdAt || a?.created_at || 0).getTime() - new Date(b?.createdAt || b?.created_at || 0).getTime())
  }
  const replyInputRefs = useRef({})
  const wallInitialScrollDoneRef = useRef(false)
  const [detailComments, setDetailComments] = useState(() => (
    isShowcase && showcaseComment
      ? [normalizeApiComment({ ...showcaseComment, replies: [] })]
      : []
  ))
  const [detailCommentsPage, setDetailCommentsPage] = useState(1)
  const [detailCommentsLoading, setDetailCommentsLoading] = useState(false)
  const [detailCommentsPagination, setDetailCommentsPagination] = useState(null)
  const [commentFilter, setCommentFilter] = useState('newest') // 'newest', 'popular', 'oldest'
  const [isSpoilerMode, setIsSpoilerMode] = useState(false)
  const [isPollMode, setIsPollMode] = useState(false)
  const [pollQuestion, setPollQuestion] = useState('')
  const [pollOptions, setPollOptions] = useState(['', ''])
  const [userPollVotes, setUserPollVotes] = useState({})
  const [revealedComments, setRevealedComments] = useState({})
  const [expandedComments, setExpandedComments] = useState({})
  const [replyingTo, setReplyingTo] = useState(null)
  // estado para cajas de respuesta por comentario (texto, abierto, submitting, etc.)
  const [replyBoxes, setReplyBoxes] = useState({})
  // state para inputs exclusivos de respuesta por comentario
  const [repliesVisible, setRepliesVisible] = useState({})
  const [mentionExists, setMentionExists] = useState({})

  // Nuevo: configuraciones para hilos anidados y paginado de replies
  const MAX_REPLY_DEPTH = typeof maxReplyDepth === 'number' ? maxReplyDepth : 2 // profundidad tras la cual se colapsa automáticamente
  const REPLIES_PAGE_LIMIT = 5
  const [repliesCollapsedByDepth, setRepliesCollapsedByDepth] = useState({})
  const [replyPages, setReplyPages] = useState({}) // { [commentId]: { page, totalPages, limit } }
  const [repliesLoadingState, setRepliesLoadingState] = useState({}) // { [commentId]: boolean }
  const repliesCacheRef = useRef({}) // caché de respuestas ya cargadas
  const requestedRecommendationCoversRef = useRef(new Set())
  const [fallbackRecommendationCovers, setFallbackRecommendationCovers] = useState({})

  useEffect(() => {
    const recommendations = []
    const collect = (items) => {
      for (const comment of items || []) {
        if (comment?.recommendedSeries) recommendations.push(comment.recommendedSeries)
        if (Array.isArray(comment?.replies)) collect(comment.replies)
      }
    }
    collect(detailComments)
    if (recommendedSeries) recommendations.push(recommendedSeries)
    Object.values(replyBoxes || {}).forEach((box) => {
      if (box?.recommendedSeries) recommendations.push(box.recommendedSeries)
    })

    for (const series of recommendations) {
      const normalizedTitle = normalizeSeriesTitle(series?.title)
      const catalogMatch = (Array.isArray(catalogSeries) ? catalogSeries : []).find((item) => (
        (series?.slug && item?.slug && String(item.slug).toLowerCase() === String(series.slug).toLowerCase()) ||
        (series?.id && item?.id && String(item.id) === String(series.id)) ||
        (normalizedTitle && normalizedTitle === normalizeSeriesTitle(item?.title))
      ))
      const slug = String(series?.slug || catalogMatch?.slug || '').trim()
      if (!slug || requestedRecommendationCoversRef.current.has(slug)) continue
      requestedRecommendationCoversRef.current.add(slug)

      const loadCover = async () => {
        let coverUrls = []

        // La base de producción contiene las portadas definitivas aunque el
        // catálogo local de desarrollo todavía tenga sus columnas vacías.
        if (PRODUCTION_API_BASE) {
          try {
            const response = await fetch(`${PRODUCTION_API_BASE}/series/${encodeURIComponent(slug)}`, {
              credentials: 'include',
              headers: {
                Accept: 'application/json',
              }
            })
            if (response.ok) {
              const result = await response.json()
              const productionSeries = result?.data?.series || result?.data || result?.series
              coverUrls = getRecommendedSeriesCovers(productionSeries)
            }
          } catch { /* El fallback local mantiene disponible la recomendación. */ }
        }

        if (!coverUrls.length) {
          try {
            const result = await api.get('spaces', `manhwas/${encodeURIComponent(slug)}/cover`, {
              cache: true,
              cacheTTL: 60 * 60 * 1000
            })
            coverUrls = getRecommendedSeriesCovers(result?.data)
          } catch { /* La recomendación sigue visible aunque no exista imagen. */ }
        }

        if (coverUrls.length) {
          setFallbackRecommendationCovers((previous) => ({ ...previous, [slug]: coverUrls }))
        }
      }

      loadCover()
    }

  }, [detailComments, recommendedSeries, replyBoxes, catalogSeries])

  // Nuevo: estado para autocompletado de menciones (main y por reply box)
  const [mentionSuggestions, setMentionSuggestions] = useState({}) // { key: { visible, items, query } }
  const mentionDebounceRef = useRef(null)
  // Debounce refs para reducir llamadas a `sendTyping` por onChange
  const typingDebounceRef = useRef({})
  // Caché local para resultados y checks en vuelo: {'user': true|false|'pending'}
  const mentionCacheRef = useRef({})
  // Map de promesas en vuelo para dedupe: { [username]: Promise<boolean> }
  const mentionInFlightRef = useRef({})
  // Indicador de escritura (BroadcastChannel)
  const TYPING_TIMEOUT_MS = 4000
  const typingChannelRef = useRef(null)
  const clientIdRef = useRef(null)
  const lastTypingEmitRef = useRef(0)
  const typingMapRef = useRef(new Map()) // Map<clientId, { ts, user, requestId }>
  const typingHandlersRef = useRef({})
  const [typingCount, setTypingCount] = useState(0)
  // Inicializar BroadcastChannel / storage listeners y helpers

  useEffect(() => {
    try {
      // client id por sesión
      let cid = null
      try { cid = sessionStorage.getItem('manhwa_comments_clientId') } catch { cid = null }
      if (!cid) {
        cid = `${Math.random().toString(36).slice(2, 9)}-${Date.now().toString(36)}`
        try { sessionStorage.setItem('manhwa_comments_clientId', cid) } catch { /* noop */ }
      }
      clientIdRef.current = cid
    } catch { /* noop */ }

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        typingChannelRef.current = new BroadcastChannel('manhwa-typing')
        typingChannelRef.current.onmessage = (ev) => {
          try { const msg = ev.data; if (msg && msg.type === 'typing') typingHandlersRef.current.handleIncomingTyping?.(msg) } catch { /* noop */ }
        }
      } else {
        // No BroadcastChannel available — skipping cross-tab typing fallback.
      }
    } catch { /* noop */ }

    const tick = setInterval(() => { try { typingHandlersRef.current.pruneTyping?.() } catch { /* noop */ } }, 1000)
    return () => {
      try { if (typingChannelRef.current && typeof typingChannelRef.current.close === 'function') typingChannelRef.current.close() } catch { /* noop */ }
      clearInterval(tick)
    }
  }, [])

  // limpiar timeouts de debounce al desmontar
  useEffect(() => {
    const debounceTimers = typingDebounceRef.current
    return () => {
      try {
        const d = debounceTimers || {}
        Object.keys(d).forEach(k => { try { clearTimeout(d[k]) } catch { /* noop */ } })
      } catch { /* noop */ }
    }
  }, [])

  const handleIncomingTyping = (msg) => {
    try {
      if (!msg || !msg.clientId) return
      typingMapRef.current.set(String(msg.clientId), { ts: msg.ts || Date.now(), user: msg.user || null, requestId: String(msg.requestId || '') })
      pruneTyping()
    } catch { /* noop */ }
  }

  const pruneTyping = () => {
    try {
      const now = Date.now()
      for (const [k, v] of Array.from(typingMapRef.current.entries())) {
        if (!v || (now - (v.ts || 0) > TYPING_TIMEOUT_MS)) typingMapRef.current.delete(k)
      }
      const reqId = detailRequest && detailRequest.id ? String(detailRequest.id) : null
      let count = 0
      for (const [k, v] of typingMapRef.current.entries()) {
        if (!k) continue
        if (k === clientIdRef.current) continue
        if (reqId && String(v.requestId) !== reqId) continue
        count += 1
      }
      setTypingCount(count)
    } catch { /* noop */ }
  }
  typingHandlersRef.current = { handleIncomingTyping, pruneTyping }

  const sendTyping = (scopeRequestId) => {
    try {
      const reqId = detailRequest && detailRequest.id ? String(detailRequest.id) : (scopeRequestId ? String(scopeRequestId) : null)
      if (!reqId) return
      const now = Date.now()
      // throttle typing emits to at most once every 2500ms to avoid spamming the server
      if (now - (lastTypingEmitRef.current || 0) < 2500) return
      lastTypingEmitRef.current = now
      const msg = { type: 'typing', requestId: reqId, clientId: clientIdRef.current || String(Math.random()), user: user ? (user.displayName || user.username) : null, ts: now }
      try {
        if (typingChannelRef.current && typeof typingChannelRef.current.postMessage === 'function') {
          typingChannelRef.current.postMessage(msg)
        } else {
          // BroadcastChannel not available — skipping fallback.
        }
      } catch { /* noop */ }
      // Enviar al servidor para que retransmita por SSE (permitir que otras pestañas, incluso privadas, reciban el evento)
      try {
        if (user) try {
          fetch(endpoint('comments', 'typing'), {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(msg)
          }).catch(() => { })
        } catch { /* noop */ }
      } catch { /* noop */ }
      typingMapRef.current.set(String(msg.clientId), { ts: now, user: msg.user, requestId: msg.requestId })
      pruneTyping()
    } catch { /* noop */ }
  }
  // Reacciones locales (optimistic UI): 'like' | 'dislike' | undefined
  const [userReactions, setUserReactions] = useState({})
  const [emojiReactions, setEmojiReactions] = useState({})
  const [emojiPickerCommentId, setEmojiPickerCommentId] = useState(null)
  const emojiPressTimerRef = useRef(null)
  const emojiHoverTimerRef = useRef(null)
  const emojiPickerCloseTimerRef = useRef(null)
  const emojiLongPressFiredRef = useRef(false)
  const emojiTouchMovedRef = useRef(false)
  const suppressLikeClickRef = useRef(false)
  // estado derivado para re-render cuando hay reacciones pendientes
  const [_pendingReactionsState, setPendingReactionsState] = useState({})
  // Cola local para persistir reacciones de forma rate-limited
  const pendingReactionsRef = useRef(new Map()) // Map<cid, { action, attempts }>
  const processPendingReactionsRef = useRef(null)

  // Registrar scroll del usuario para no interferir con ajustes automáticos
  useEffect(() => {
    const handler = () => { try { lastUserScrollRef.current = Date.now() } catch { /* noop */ } }
    try {
      window.addEventListener('scroll', handler, { passive: true })
    } catch { window.addEventListener('scroll', handler) }
    const c = commentsContainerRef.current
    if (c && c.addEventListener) {
      try { c.addEventListener('scroll', handler, { passive: true }) } catch { c.addEventListener('scroll', handler) }
    }
    return () => {
      try { window.removeEventListener('scroll', handler) } catch { /* noop */ }
      if (c && c.removeEventListener) try { c.removeEventListener('scroll', handler) } catch { /* noop */ }
    }
  }, [])
  const reactionProcessorRunningRef = useRef(false)
  // Refs para animación FLIP de reordenamiento
  const commentNodesRef = useRef({})
  const positionsRef = useRef({})
  const FLIP_ANIM_MS = 300
  const lastUserScrollRef = useRef(0)
  const [showNewCommentBtn, setShowNewCommentBtn] = useState(false)
  const latestIncomingCommentRef = useRef(null)

  useLayoutEffect(() => {
    if (isShowcase) return
    try {
      const nodes = commentNodesRef.current || {}
      const newPositions = {}
      Object.keys(nodes).forEach(id => {
        const el = nodes[id]
        if (!el) return
        const r = el.getBoundingClientRect()
        newPositions[id] = r.top
      })

      const prevPositions = positionsRef.current || {}
      // elegir comentario "leído" en base a la posición previa (centro de viewport)
      let preserveId = null
      try {
        const center = (window.innerHeight || document.documentElement.clientHeight) / 2
        let best = { id: null, diff: Infinity }
        Object.keys(prevPositions).forEach(id => {
          const p = prevPositions[id]
          if (typeof p === 'number') {
            const d = Math.abs(p - center)
            if (d < best.diff) { best = { id, diff: d } }
          }
        })
        preserveId = best.id
      } catch { preserveId = null }

      // aplicar FLIP a cada elemento
      Object.keys(newPositions).forEach(id => {
        const el = nodes[id]
        const prev = prevPositions[id]
        const now = newPositions[id]
        if (typeof prev !== 'undefined' && el && prev !== now) {
          const delta = prev - now
          if (delta) {
            el.style.transition = `transform ${FLIP_ANIM_MS}ms ease`
            el.style.transform = `translateY(${delta}px)`
            // forzar reflow
            void el.offsetHeight
            el.style.transform = ''
            const cleanup = () => {
              try { el.style.transition = ''; el.style.transform = '' } catch { /* noop */ }
              el.removeEventListener('transitionend', cleanup)
            }
            el.addEventListener('transitionend', cleanup)
          }
        }
      })

      // Ajustar scroll para mantener el elemento "preservado" en la misma posición visual
      try {
        const now = newPositions[preserveId]
        const prev = prevPositions[preserveId]
        const recentScroll = Date.now() - (lastUserScrollRef.current || 0)
        // no interferir si el usuario acaba de scrollear
        if (preserveId && typeof now === 'number' && typeof prev === 'number' && recentScroll > 300) {
          const scrollDelta = now - prev
          if (Math.abs(scrollDelta) > 2) {
            // preferir scroll del contenedor si existe, sino window
            const sc = commentsContainerRef.current && commentsContainerRef.current.scrollTop !== undefined ? commentsContainerRef.current : window
            if (sc && sc === window) {
              window.scrollBy(0, scrollDelta)
            } else if (sc && sc.scrollBy) {
              sc.scrollBy(0, scrollDelta)
            } else if (sc && typeof sc.scrollTop !== 'undefined') {
              sc.scrollTop = sc.scrollTop + scrollDelta
            }
          }
        }
      } catch { /* noop */ }

      positionsRef.current = newPositions
    } catch { /* noop */ }
  }, [detailComments, isShowcase])

  const queueReaction = (cid, action) => {
    try {
      const key = String(cid)
      const cur = pendingReactionsRef.current.get(key) || { action: null, attempts: 0 }
      // Guardar la última intención para este comentario (evita enviar acciones obsoletas)
      pendingReactionsRef.current.set(key, { action, attempts: cur.attempts || 0 })
      // marcar en estado para que UI refleje que está pendiente
      try { setPendingReactionsState(prev => ({ ...(prev || {}), [key]: true })) } catch { /* noop */ }
      // arrancar el procesador si no está corriendo
      if (!reactionProcessorRunningRef.current) processPendingReactions()
    } catch { /* noop */ }
  }

  const processPendingReactions = async () => {
    if (reactionProcessorRunningRef.current) return
    reactionProcessorRunningRef.current = true
    try {
      while (pendingReactionsRef.current.size > 0) {
        // tomar la primera entrada (Map mantiene inserción; OK para round-robin simple)
        const firstKey = pendingReactionsRef.current.keys().next().value
        if (!firstKey) break
        const item = pendingReactionsRef.current.get(firstKey)
        if (!item) { pendingReactionsRef.current.delete(firstKey); continue }
        const cid = firstKey
        const action = item.action
        // enviar sólo si hay una acción válida
        if (!action) { pendingReactionsRef.current.delete(cid); continue }

        try {
          if (action === 'like') {
            const res = await api.post('comments', `${cid}/like`)
            const data = (res && res.data) || res || null
            const likes = data?.data?.likesCount ?? data?.likesCount ?? null
            const dislikes = data?.data?.dislikesCount ?? data?.dislikesCount ?? null
            if (likes !== null || dislikes !== null) {
              setDetailComments(prevComments => maybeSortComments((prevComments || []).map(c => {
                if (!c) return c
                if (String(c.id ?? c._id) !== cid) return c
                return { ...c, likesCount: (likes !== null ? likes : c.likesCount), dislikesCount: (dislikes !== null ? dislikes : c.dislikesCount) }
              })))
            }
            // confirmado, quitar de la cola
            pendingReactionsRef.current.delete(cid)
            try { setPendingReactionsState(prev => { const n = { ...(prev || {}) }; delete n[cid]; return n }) } catch { /* noop */ }
          } else if (action === 'dislike') {
            const res = await api.post('comments', `${cid}/dislike`)
            const data = (res && res.data) || res || null
            const likes = data?.data?.likesCount ?? data?.likesCount ?? null
            const dislikes = data?.data?.dislikesCount ?? data?.dislikesCount ?? null
            if (likes !== null || dislikes !== null) {
              setDetailComments(prevComments => maybeSortComments((prevComments || []).map(c => {
                if (!c) return c
                if (String(c.id ?? c._id) !== cid) return c
                return { ...c, likesCount: (likes !== null ? likes : c.likesCount), dislikesCount: (dislikes !== null ? dislikes : c.dislikesCount) }
              })))
            }
            pendingReactionsRef.current.delete(cid)
            try { setPendingReactionsState(prev => { const n = { ...(prev || {}) }; delete n[cid]; return n }) } catch { /* noop */ }
          } else if (action === 'remove') {
            const res = await api.del('comments', `${cid}/vote`)
            const data = (res && res.data) || res || null
            const likes = data?.data?.likesCount ?? data?.likesCount ?? null
            const dislikes = data?.data?.dislikesCount ?? data?.dislikesCount ?? null
            if (likes !== null || dislikes !== null) {
              setDetailComments(prevComments => maybeSortComments((prevComments || []).map(c => {
                if (!c) return c
                if (String(c.id ?? c._id) !== cid) return c
                return { ...c, likesCount: (likes !== null ? likes : c.likesCount), dislikesCount: (dislikes !== null ? dislikes : c.dislikesCount) }
              })))
            }
            pendingReactionsRef.current.delete(cid)
            try { setPendingReactionsState(prev => { const n = { ...(prev || {}) }; delete n[cid]; return n }) } catch { /* noop */ }
          } else {
            pendingReactionsRef.current.delete(cid)
          }
        } catch (err) {
          // manejar 401 -> abrir login y vaciar cola para no seguir enviando
          if (err && err.status === 401) {
            try { openLogin() } catch { /* noop */ }
            pendingReactionsRef.current.clear()
            break
          }
          // En caso de 429 o fallo temporal, incrementar intentos y reintentar después
          const attempts = (item.attempts || 0) + 1
          if (attempts >= 5) {
            // dar por perdido tras varios intentos y eliminar la entrada
            console.warn('No se pudo persistir reacción tras varios intentos', cid, action, err)
            pendingReactionsRef.current.delete(cid)
            try { setPendingReactionsState(prev => { const n = { ...(prev || {}) }; delete n[cid]; return n }) } catch { /* noop */ }
          } else {
            pendingReactionsRef.current.set(cid, { action: item.action, attempts })
            // esperar un backoff antes de reintentar
            const waitMs = Math.min(2000 * attempts, 8000)
            await new Promise(r => setTimeout(r, waitMs))
          }
        }

        // pequeño throttle entre requests para evitar ráfagas
        await new Promise(r => setTimeout(r, 180))
      }
    } finally {
      reactionProcessorRunningRef.current = false
    }
  }
  processPendingReactionsRef.current = processPendingReactions

  // Intentar vaciar la cola al salir de la página (mejor esfuerzo)
  useEffect(() => {
    const flushOnUnload = () => {
      try {
        // Intentar iniciar el procesador (no se puede await en beforeunload), es best-effort
        if (pendingReactionsRef.current && pendingReactionsRef.current.size > 0) {
          try { processPendingReactionsRef.current?.() } catch { /* noop */ }
        }
      } catch { /* noop */ }
    }
    window.addEventListener('beforeunload', flushOnUnload)
    return () => window.removeEventListener('beforeunload', flushOnUnload)
  }, [])

  const toggleReveal = (id) => {
    setRevealedComments(prev => ({ ...prev, [id]: !prev[id] }))
  }

  const toggleReplies = async (id) => {
    const isCurrentlyVisible = repliesVisible[id]

    setRepliesVisible(prev => {
      const next = { ...prev, [id]: !prev[id] }
      return next
    })

    // Si se est\u00e1 abriendo y no hay respuestas cargadas, cargarlas
    if (!isCurrentlyVisible) {
      const hasReplies = (detailComments || []).some(c =>
        String(c.id ?? c._id) === String(id) &&
        Array.isArray(c.replies) &&
        c.replies.length > 0
      )

      if (!hasReplies) {
        try {
          await fetchRepliesPage(id, 1)
          // Scroll suave al comentario despu\u00e9s de cargar
          setTimeout(() => {
            try {
              const node = commentNodesRef.current[String(id)]
              if (node) node.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
            } catch { /* noop */ }
          }, 150)
        } catch { /* noop */ }
      }
    }
  }

  const commentIsSpoiler = (c) => {
    return !!(c && (c.isSpoiler || c.spoiler || c.is_spoiler || c.spoiler_flag))
  }

  const checkUsernameExists = async (username) => {
    try {
      if (!username) return
      const key = String(username).toLowerCase()
      // If we have a cached boolean result, update state and return it
      const cache = mentionCacheRef.current || {}
      if (typeof cache[key] !== 'undefined') {
        try { setMentionExists(prev => ({ ...prev, [key]: !!cache[key] })) } catch { /* noop */ }
        return cache[key]
      }

      // If a check for this username is already in flight, return the same Promise
      const inflight = mentionInFlightRef.current || {}
      if (inflight[key]) return inflight[key]

      // Create and store the in-flight promise
      const p = (async () => {
        try {
          const res = await api.get('users', `check-username?username=${encodeURIComponent(key)}`)
          const available = res && res.data && typeof res.data.available !== 'undefined' ? res.data.available : (res && res.available)
          const exists = available === false
          // store result in cache and state
          mentionCacheRef.current = { ...(mentionCacheRef.current || {}), [key]: !!exists }
          try { setMentionExists(prev => ({ ...prev, [key]: !!exists })) } catch { /* noop */ }
          return !!exists
        } catch {
          // On error, mark as not existing to avoid retry storms
          try {
            mentionCacheRef.current = { ...(mentionCacheRef.current || {}), [key]: false }
            setMentionExists(prev => ({ ...prev, [key]: false }))
          } catch { /* noop */ }
          return false
        } finally {
          try { if (mentionInFlightRef.current) delete mentionInFlightRef.current[key] } catch { /* noop */ }
        }
      })()

      mentionInFlightRef.current = { ...(mentionInFlightRef.current || {}), [key]: p }
      return p
    } catch {
      // Shouldn't happen, but swallow and mark as non-existent
      try {
        const k = String(username).toLowerCase()
        mentionCacheRef.current = { ...(mentionCacheRef.current || {}), [k]: false }
        setMentionExists(prev => ({ ...prev, [k]: false }))
      } catch { /* noop */ }
    }
  }

  // Estado y helpers para editar comentario
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [editingComment, setEditingComment] = useState(null)
  const [editText, setEditText] = useState('')
  const [editIsSpoiler, setEditIsSpoiler] = useState(false)
  const [editSubmitting, setEditSubmitting] = useState(false)
  const [reportModalOpen, setReportModalOpen] = useState(false)
  const [reportingComment, setReportingComment] = useState(null)
  const [reportReason, setReportReason] = useState('spam')
  const [reportDescription, setReportDescription] = useState('')
  const [reportSubmitting, setReportSubmitting] = useState(false)
  const [reportSent, setReportSent] = useState(false)
  const [reportError, setReportError] = useState('')

  useEffect(() => {
    if (!isWall) {
      setWallKeyboardOffset(0)
      return
    }

    const viewport = window.visualViewport
    const updateOffset = () => {
      if (!viewport) {
        setWallKeyboardOffset(0)
        return
      }
      const offset = Math.max(0, window.innerHeight - (viewport.height + viewport.offsetTop))
      setWallKeyboardOffset(offset)
    }

    updateOffset()
    viewport?.addEventListener('resize', updateOffset)
    viewport?.addEventListener('scroll', updateOffset)
    window.addEventListener('orientationchange', updateOffset)
    return () => {
      viewport?.removeEventListener('resize', updateOffset)
      viewport?.removeEventListener('scroll', updateOffset)
      window.removeEventListener('orientationchange', updateOffset)
    }
  }, [isWall])

  useEffect(() => {
    const composer = wallComposerRef.current
    if (!isWall || !composer || typeof ResizeObserver === 'undefined') return
    const updateHeight = () => setWallComposerHeight(Math.ceil(composer.getBoundingClientRect().height))
    updateHeight()
    const observer = new ResizeObserver(updateHeight)
    observer.observe(composer)
    return () => observer.disconnect()
  }, [isWall, user])

  const openEditModal = (comment) => {
    if (!comment) return
    setEditingComment(comment)
    setEditText(comment.content || '')
    setEditIsSpoiler(!!comment.isSpoiler)
    setEditModalOpen(true)
  }

  const openReportModal = (comment) => {
    if (!user) {
      openLogin()
      return
    }
    setReportingComment(comment)
    setReportReason('spam')
    setReportDescription('')
    setReportSent(false)
    setReportError('')
    setReportModalOpen(true)
  }

  const submitReport = async () => {
    if (!reportingComment?.id) return
    setReportSubmitting(true)
    setReportSent(false)
    setReportError('')
    try {
      await api.post('comments', `${reportingComment.id}/report`, {
        reason: reportReason,
        description: reportDescription.trim()
      })
      setReportSent(true)
    } catch (err) {
      if (err?.status === 401) {
        openLogin()
        return
      }
      const code = err?.body?.code || err?.body?.error?.code
      setReportError(code === 'ALREADY_REPORTED'
        ? (lang === 'en' ? 'You have already reported this comment.' : 'Ya reportaste este comentario.')
        : (err?.message || (lang === 'en' ? 'Could not send the report.' : 'No se pudo enviar el reporte.')))
    } finally {
      setReportSubmitting(false)
    }
  }

  // legacy: replaced by `canEditComment` / `canDeleteComment`

  const hasAdminRole = () => {
    try {
      if (!user) return false
      const role = String(user.role || '').toLowerCase()
      if (role === 'admin' || role === 'superadmin' || role === 'super-admin' || role === 'super_admin') return true
      if (Array.isArray(user.roles) && user.roles.some(r => {
        const rr = String(r || '').toLowerCase()
        return rr === 'admin' || rr === 'superadmin' || rr === 'super-admin' || rr === 'super_admin'
      })) return true
      return false
    } catch { return false }
  }

  const canEditComment = (comment) => {
    try {
      if (!user || !comment) return false
      // Allow admins to edit any comment
      if (hasAdminRole()) return true
      const uid = String(user.id || user._id || user.userId || '')
      const authorId = String(comment.author?.id ?? comment.author?.userId ?? comment.author?._id ?? comment.id ?? '')
      return uid && authorId && uid === authorId
    } catch { return false }
  }

  const canDeleteComment = (comment) => {
    try {
      if (!comment) return false
      if (hasAdminRole()) return true
      return canEditComment(comment)
    } catch { return false }
  }

  const updateCommentInState = (updated) => {
    if (!updated || !updated.id) return
    setDetailComments(prev => {
      if (!Array.isArray(prev)) return prev
      // Try update top-level
      let found = false
      const next = prev.map(c => {
        if (!c) return c
        if (String(c.id ?? c._id) === String(updated.id)) {
          found = true
          return { ...c, ...updated }
        }
        // update inside replies
        if (Array.isArray(c.replies)) {
          const rnext = c.replies.map(r => (String(r.id) === String(updated.id) ? { ...r, ...updated } : r))
          return { ...c, replies: rnext }
        }
        return c
      })
      if (found) return next
      return prev
    })
  }

  const removeCommentFromState = (id) => {
    if (!id) return
    setDetailComments(prev => {
      if (!Array.isArray(prev)) return prev
      // remove top-level
      const filtered = prev.filter(c => String(c.id ?? c._id) !== String(id))
      // also remove from replies
      return filtered.map(c => {
        if (!Array.isArray(c.replies)) return c
        return { ...c, replies: c.replies.filter(r => String(r.id) !== String(id)) }
      })
    })
  }

  const handleSaveEdit = async () => {
    if (!editingComment) return
    if (!canEditComment(editingComment)) {
      alert('No tienes permiso para editar este comentario.')
      setEditModalOpen(false)
      setEditingComment(null)
      return
    }
    const id = String(editingComment.id || editingComment._id || editingComment._id)
    if (!id) return
    if ((String(editText || '').trim().length) < 1) return
    setEditSubmitting(true)
    try {
      const payload = { content: String(editText || '').trim() }
      payload.isSpoiler = !!editIsSpoiler
      const res = await api.put('comments', String(id), payload)
      const updated = (res && res.data && res.data.comment) ? res.data.comment : (res && res.comment) || null
      if (updated) {
        updateCommentInState(updated)
      } else {
        // fallback: update local optimistic
        updateCommentInState({ id, content: payload.content, isSpoiler: payload.isSpoiler })
      }
      setEditModalOpen(false)
      setEditingComment(null)
    } catch (err) {
      if (err && err.status === 401) { openLogin(); return }
      console.warn('Error editando comentario', err)
    } finally {
      setEditSubmitting(false)
    }
  }

  const handleDeleteComment = async (id) => {
    if (!id) return
    // find comment object to validate permission
    const target = (detailComments || []).find(c => String(c.id ?? c._id) === String(id)) || null
    if (target && !canDeleteComment(target)) {
      alert('No tienes permiso para eliminar este comentario.')
      return
    }
    if (!window.confirm('¿Eliminar este comentario? Esta acción no se puede deshacer.')) return
    // Optimistic remove
    const prev = detailComments
    removeCommentFromState(id)
    try {
      await api.del('comments', String(id))
    } catch (err) {
      // revertir en error
      try { setDetailComments(prev) } catch { /* noop */ }
      if (err && err.status === 401) { openLogin(); return }
      console.warn('Error eliminando comentario', err)
    }
  }

  // When comments change, pre-check mentioned usernames (top-level and replies)
  useEffect(() => {
    if (isShowcase) return
    try {
      const names = new Set()
      const addFromText = (text) => {
        if (!text || typeof text !== 'string') return
        const re = /@([a-zA-Z0-9_.-]+)/g
        let m
        while ((m = re.exec(text)) !== null) {
          if (m[1]) names.add(m[1].toLowerCase())
        }
      }
      (detailComments || []).forEach(c => {
        addFromText(c.content)
        if (Array.isArray(c.replies)) c.replies.forEach(r => addFromText(r.content))
      })
      names.forEach(n => {
        // call checkUsernameExists which dedupes via in-flight map and cache
        try { checkUsernameExists(n) } catch { /* noop */ }
      })
    } catch { /* noop */ }
  }, [detailComments, isShowcase])

  const renderContentWithMentions = (text, topLevelId) => {
    if (!text) return null
    const parts = []
    let lastIndex = 0
    const re = /@([a-zA-Z0-9_.-]+)/g
    let m
    let idx = 0
    while ((m = re.exec(text)) !== null) {
      const start = m.index
      const before = text.slice(lastIndex, start)
      if (before) parts.push(<Text key={`t-${topLevelId}-${idx++}`} component="span" style={{ color: 'var(--text-color)' }}>{before}</Text>)
      const uname = m[1]
      const key = String(uname).toLowerCase()
      const exists = mentionExists[key]
      if (exists) {
        parts.push(
          <Text
            key={`m-${topLevelId}-${idx++}`}
            component="a"
            href={`/users/${encodeURIComponent(uname)}`}
            style={{ color: 'rgb(var(--accent-cyan))', cursor: 'pointer', textDecoration: 'none' }}
          >
            @{uname}
          </Text>
        )
      } else {
        parts.push(<Text key={`m-${topLevelId}-${idx++}`} component="span" style={{ color: 'var(--text-color)' }}>@{uname}</Text>)
      }
      lastIndex = re.lastIndex
    }
    const rest = text.slice(lastIndex)
    if (rest) parts.push(<Text key={`t-${topLevelId}-${idx++}`} component="span" style={{ color: 'var(--text-color)' }}>{rest}</Text>)
    return <span>{parts}</span>
  }

  // Renderizar contenido con truncado para comentarios largos
  const renderTruncatedContent = (text, commentId, maxLength = 400) => {
    if (!text) return null
    const isExpanded = expandedComments[commentId]
    const needsTruncation = text.length > maxLength

    if (!needsTruncation) {
      return renderContentWithMentions(text, commentId)
    }

    const displayText = isExpanded ? text : text.slice(0, maxLength)

    return (
      <>
        {renderContentWithMentions(displayText, commentId)}
        {!isExpanded && <span style={{ color: 'var(--dimmed-text)' }}>...</span>}
        <div style={{ marginTop: 8 }}>
          <Button
            variant="subtle"
            size="xs"
            onClick={() => setExpandedComments(prev => ({ ...prev, [commentId]: !prev[commentId] }))}
            styles={{
              root: {
                color: 'rgb(var(--accent-cyan))',
                padding: '4px 8px',
                height: 'auto',
                fontSize: '12px',
                fontWeight: 600
              }
            }}
          >
            {isExpanded ? 'Ver menos' : 'Ver más'}
          </Button>
        </div>
      </>
    )
  }

  // Dedupe comments by `id` to avoid duplicate React keys
  const dedupeComments = (arr) => {
    if (!Array.isArray(arr)) return []
    const seen = new Set()
    const out = []
    for (const c of arr) {
      const id = c && (c.id ?? c._id ?? null)
      if (id == null) {
        out.push(c)
        continue
      }
      const sid = String(id)
      if (!seen.has(sid)) {
        seen.add(sid)
        out.push(c)
      }
    }
    return out
  }

  // Validación de longitud de comentario
  const MIN_COMMENT_LENGTH = detailRequest?.targetType === 'wall' ? 1 : 5
  const MAX_COMMENT_LENGTH = detailRequest?.targetType === 'wall' ? 500 : 1000
  const trimmedLength = commentText.trim().length
  const isTooShort = trimmedLength > 0 && trimmedLength < MIN_COMMENT_LENGTH
  const isTooLong = trimmedLength > MAX_COMMENT_LENGTH

  // Validar si la encuesta está completa (solo si el modo está activo)
  const isPollComplete = isPollMode && pollQuestion.trim().length > 0 && pollOptions.filter(opt => opt.trim().length > 0).length >= 2

  // Validar si el comentario de texto es válido
  const isTextValid = trimmedLength >= MIN_COMMENT_LENGTH && trimmedLength <= MAX_COMMENT_LENGTH

  // Permitir enviar si:
  // 1) El comentario de texto es válido, O
  // 2) La encuesta está completa (con o sin texto)
  const canSubmit = isTextValid || isPollComplete

  useEffect(() => {
    if (!seriesPickerOpen || seriesSearch.trim().length < 2) {
      setSeriesResults([])
      return undefined
    }
    const timer = setTimeout(async () => {
      setSeriesSearching(true)
      try {
        let res
        if (PRODUCTION_API_BASE) {
          const response = await fetch(`${PRODUCTION_API_BASE}/search/series?q=${encodeURIComponent(seriesSearch.trim())}&limit=8`, {
            credentials: 'include',
            headers: {
              Accept: 'application/json',
            }
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          res = await response.json()
        } else {
          res = await api.get('search', `series?q=${encodeURIComponent(seriesSearch.trim())}&limit=8`)
        }
        const rows = res?.data?.results?.series || res?.data?.series || res?.results?.series || []
        setSeriesResults(rows)
      } catch {
        try {
          const res = await api.get('search', `series?q=${encodeURIComponent(seriesSearch.trim())}&limit=8`)
          setSeriesResults(res?.data?.results?.series || res?.data?.series || res?.results?.series || [])
        } catch { setSeriesResults([]) }
      } finally { setSeriesSearching(false) }
    }, 250)
    return () => clearTimeout(timer)
  }, [seriesPickerOpen, seriesSearch])

  const chooseRecommendedSeries = (series) => {
    const normalizedSeries = normalizeRecommendedSeries(series)
    if (seriesPickerTarget) {
      setReplyBoxes(prev => ({ ...(prev || {}), [seriesPickerTarget]: { ...(prev[seriesPickerTarget] || {}), recommendedSeries: normalizedSeries } }))
    } else {
      setRecommendedSeries(normalizedSeries)
    }
    setSeriesPickerOpen(false)
    setSeriesPickerTarget(null)
    setSeriesSearch('')
  }

  const openReplySeriesPicker = (parentId) => {
    setSeriesPickerTarget(parentId)
    setSeriesPickerOpen(true)
    requestAnimationFrame(() => {
      setTimeout(() => {
        const box = document.querySelector(`[data-reply-box="${String(parentId)}"]`)
        box?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }, 80)
    })
  }

  useEffect(() => {
    if (!seriesPickerOpen || !seriesPickerTarget || seriesResults.length === 0) return
    const frame = requestAnimationFrame(() => {
      const box = document.querySelector(`[data-reply-box="${String(seriesPickerTarget)}"]`)
      box?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [seriesPickerOpen, seriesPickerTarget, seriesResults.length])

  const fetchTargetComments = async (page = 1, limit = 50) => {
    setDetailCommentsLoading(true)
    setCommentError('')
    try {
      const target = resolveCommentTarget(detailRequest)
      if (!target?.targetId) throw new Error('No se pudo identificar el destino de los comentarios')

      const query = new URLSearchParams({ page: String(page), limit: String(limit) }).toString()
      let res
      if (target.targetType === 'series') {
        if (!target.slug) throw new Error('No se pudo identificar la serie')
        res = await api.get('series', target.slug + '/comments?' + query)
      } else if (target.targetType === 'chapter') {
        if (!target.seriesSlug || !target.chapterSlug) throw new Error('No se pudo identificar el capítulo')
        res = await api.get('chapters', target.seriesSlug + '/' + target.chapterSlug + '/comments?' + query)
      } else if (target.targetType === 'collection') {
        if (!target.slug) throw new Error('No se pudo identificar la colección')
        res = await api.get('collections', (target.publicId || target.slug) + '/comments?' + query)
      } else if (target.targetType === 'wall') {
        res = await api.get('wall', 'comments?' + query)
      } else {
        res = await api.get('requests', target.targetId + '/comments?' + query)
      }
      if (res && res.data) {
        const comments = res.data.comments || []
        const deduped = dedupeComments(comments)
        const normalized = deduped.map(normalizeApiComment)
        setDetailComments(isWall ? sortWallComments(normalized) : maybeSortComments(normalized))
        fetchCommentEmojiReactions(normalized)
        // cargar respuestas si existen
        setTimeout(() => { loadRepliesForComments(normalized) }, 60)
        // Si el usuario está logueado, intentar obtener sus reacciones para esta request
        try { if (user) fetchMyReactions(target).catch(() => { }) } catch { /* noop */ }
        // Cargar votos de encuestas
        try { loadPollVotes(normalized) } catch { /* noop */ }
        setDetailCommentsPagination(res.data.pagination || null)
        // inicializar estado de visibilidad de respuestas (visibles si hay 4 o menos, ocultas si hay 5+)
        setRepliesVisible(prev => {
          const next = { ...prev }
          comments.forEach(c => {
            const rc = c.repliesCount || c.replies_count || (Array.isArray(c.replies) ? c.replies.length : 0)
            if (rc > 0 && typeof next[c.id] === 'undefined') {
              next[c.id] = rc < 5
            }
          })
          return next
        })
        // Ensure spoilers are hidden by default unless user already revealed them
        setRevealedComments(prev => {
          const next = { ...prev }
          comments.forEach(c => {
            if (commentIsSpoiler(c) && typeof next[c.id] === 'undefined') next[c.id] = false
          })
          return next
        })
      } else if (Array.isArray(res)) {
        const deduped = dedupeComments(res)
        const normalized = deduped.map(normalizeApiComment)
        setDetailComments(isWall ? sortWallComments(normalized) : maybeSortComments(normalized))
        fetchCommentEmojiReactions(normalized)
        setTimeout(() => { loadRepliesForComments(normalized) }, 60)
        try { loadPollVotes(normalized) } catch { /* noop */ }
        setDetailCommentsPagination(null)
        setRepliesVisible(prev => {
          const next = { ...prev }
          res.forEach(c => {
            const rc = c.repliesCount || c.replies_count || (Array.isArray(c.replies) ? c.replies.length : 0)
            if (rc > 0 && typeof next[c.id] === 'undefined') {
              next[c.id] = rc < 5
            }
          })
          return next
        })
        setRevealedComments(prev => {
          const next = { ...prev }
          res.forEach(c => {
            if (commentIsSpoiler(c) && typeof next[c.id] === 'undefined') next[c.id] = false
          })
          return next
        })
      }
    } catch (err) {
      console.warn('Error cargando comentarios', err)
      setCommentError(err?.message || 'No se pudieron cargar los comentarios')
    } finally {
      setDetailCommentsLoading(false)
    }
  }
  fetchTargetCommentsRef.current = fetchTargetComments

  // Obtener las reacciones del usuario logueado para los comentarios de esta request
  const fetchMyReactions = async (target = resolveCommentTarget(detailRequest)) => {
    try {
      if (!user || !target?.targetId) return
      const qs = new URLSearchParams({ targetType: target.targetType, targetId: target.targetId }).toString()
      const res = await api.get('comments', 'my-reactions?' + qs)
      const data = (res && res.data) || res || null
      if (!data) return
      const mapping = {}
      if (Array.isArray(data.reactions)) {
        data.reactions.forEach(r => {
          if (r && r.commentId && r.reaction) mapping[String(r.commentId)] = r.reaction
        })
      } else if (Array.isArray(data)) {
        data.forEach(r => { if (r && r.commentId && r.reaction) mapping[String(r.commentId)] = r.reaction })
      } else if (data.reactions && typeof data.reactions === 'object') {
        Object.keys(data.reactions).forEach(k => { mapping[String(k)] = data.reactions[k] })
      }
      setUserReactions(mapping)
    } catch { /* noop */ }
  }

  const fetchCommentEmojiReactions = async (items) => {
    try {
      const ids = []
      const collect = (list) => (list || []).forEach(comment => {
        const id = comment?.id ?? comment?._id
        if (id) ids.push(String(id))
        if (Array.isArray(comment?.replies)) collect(comment.replies)
      })
      collect(items)
      if (!ids.length) return
      const qs = new URLSearchParams({ commentIds: [...new Set(ids)].slice(0, 100).join(',') }).toString()
      const res = await api.get('comments', `reactions?${qs}`)
      const data = res?.data?.reactions ?? res?.reactions ?? {}
      const defaults = Object.fromEntries([...new Set(ids)].map(id => [id, { counts: {}, mine: null }]))
      setEmojiReactions(prev => ({ ...(prev || {}), ...defaults, ...data }))
    } catch { /* keep comment list usable if reaction counts are unavailable */ }
  }

  const handleEmojiReaction = async (commentId, emoji) => {
    if (!user) { setEmojiPickerCommentId(null); openLogin(); return }
    const id = String(commentId)
    const current = emojiReactions[id] || { counts: {}, mine: null }
    const nextEmoji = current.mine === emoji ? null : emoji
    const counts = { ...(current.counts || {}) }
    if (current.mine) {
      counts[current.mine] = Math.max(0, (counts[current.mine] || 0) - 1)
      if (!counts[current.mine]) delete counts[current.mine]
    }
    if (nextEmoji) counts[nextEmoji] = (counts[nextEmoji] || 0) + 1
    setEmojiReactions(prev => ({ ...(prev || {}), [id]: { counts, mine: nextEmoji } }))
    setEmojiPickerCommentId(null)
    try {
      const res = await api.post('comments', `${id}/reactions`, { emoji: nextEmoji })
      const data = res?.data?.data ?? res?.data ?? res
      if (data?.counts) setEmojiReactions(prev => ({ ...(prev || {}), [id]: { counts: data.counts, mine: data.myEmoji ?? null } }))
    } catch (err) {
      fetchCommentEmojiReactions([{ id }])
      if (err?.status === 401) openLogin()
      else console.warn('Error enviando reacción emoji', err)
    }
  }

  // Cargar votos de encuestas para los comentarios
  const loadPollVotes = async (comments) => {
    try {
      const commentsWithPolls = []
      const processComment = (c) => {
        if (c.poll && c.poll.options) {
          commentsWithPolls.push(c)
        }
        if (Array.isArray(c.replies)) {
          c.replies.forEach(processComment)
        }
      }
      comments.forEach(processComment)

      if (commentsWithPolls.length === 0) return

      // Los datos de encuestas ahora vienen completos del backend
      const newUserVotes = {}

      for (const comment of commentsWithPolls) {
        try {
          const cid = String(comment.id ?? comment._id)

          // Si el backend indica que el usuario votó, guardar su voto
          if (comment.poll.user_voted && comment.poll.user_voted_option_id) {
            newUserVotes[cid] = comment.poll.user_voted_option_id
          }
        } catch {
          // Ignorar errores individuales
        }
      }

      setUserPollVotes(prev => ({ ...prev, ...newUserVotes }))
    } catch {
      /* noop */
    }
  }

  // Prefijar mención @username en el textarea y enfocarlo al responder
  const handleReply = (author, parentId, replyId = null) => {
    try {
      if (!author || !parentId) return
      const uname = author.username || author.displayName || ''
      if (!uname) return
      // abrir caja de respuesta específica para este comentario
      setReplyBoxes(prev => {
        const cur = prev[parentId] || { open: false, text: '' }
        // Si ya está abierto y hacemos click de nuevo, mantenerlo abierto pero actualizar el target
        const shouldOpen = !cur.open || cur.open
        // asegurarse de que haya un espacio al final cuando se abre
        let nextText = `@${uname} `
        if (shouldOpen) {
          if (!nextText.endsWith(' ')) nextText = nextText + ' '
        }
        return {
          ...prev,
          [parentId]: {
            ...cur,
            open: true,
            text: nextText,
            replyTargetId: replyId || null
          }
        }
      })
      // enfocar el textarea de respuesta y colocar el cursor al final
      setTimeout(() => {
        try {
          const el = replyInputRefs.current[parentId]
          if (el && typeof el.focus === 'function') {
            el.focus()
            try {
              const val = (el.value != null) ? el.value : (el.textContent != null ? el.textContent : '')
              const len = String(val).length
              if (typeof el.setSelectionRange === 'function') {
                el.setSelectionRange(len, len)
              } else if (typeof el.selectionStart !== 'undefined') {
                el.selectionStart = el.selectionEnd = len
              }
            } catch { /* noop */ }
          }
        } catch { /* noop */ }
      }, 140)
    } catch { /* noop */ }
  }

  // Detectar token de mención en inputs de reply al escribir
  const setReplyBoxTextWithMention = (parentId, text) => {
    setReplyBoxes(prev => ({ ...(prev || {}), [parentId]: { ...(prev[parentId] || {}), text } }))
    checkForMentionToken(text, parentId)
    // Debounced sendTyping to avoid one request per keystroke
    try {
      const k = String(parentId || 'main')
      if (typingDebounceRef.current[k]) clearTimeout(typingDebounceRef.current[k])
      typingDebounceRef.current[k] = setTimeout(() => {
        try { sendTyping() } catch { /* noop */ }
        try { delete typingDebounceRef.current[k] } catch { /* noop */ }
      }, 700)
    } catch { /* noop */ }
  }

  const cancelReplyBox = (parentId) => {
    if (String(seriesPickerTarget || '') === String(parentId)) {
      setSeriesPickerOpen(false)
      setSeriesPickerTarget(null)
      setSeriesSearch('')
    }
    setReplyBoxes(prev => ({ ...(prev || {}), [parentId]: { ...(prev[parentId] || {}), open: false, replyTargetId: null } }))
  }

  // devuelve longitud del contenido real excluyendo menciones iniciales como "@user "
  const contentLengthExcludingMentions = (txt) => {
    try {
      const s = String(txt || '').trim()
      // quitar una o varias menciones al inicio: @user1 @user2 ...
      const without = s.replace(/^(?:@[A-Za-z0-9_]+\s*)+/, '').trim()
      return without.length
    } catch { return 0 }
  }

  const handleSubmitReply = async (parentId) => {
    const box = replyBoxes[parentId] || {}
    const text = String((box.text || '')).trim()
    if (!text) return
    // evitar envíos duplicados si ya está en submitting
    if (box.submitting) return
    // dedupe por parentId + contenido
    const postKey = `${String(parentId)}::${String(text)}`
    if (pendingPostsRef.current.has(postKey)) return
    // asegurar que hay contenido real aparte de menciones iniciales
    if (contentLengthExcludingMentions(text) < MIN_COMMENT_LENGTH) return
    if (!detailRequest || !detailRequest.id) return
    setReplyBoxes(prev => ({ ...(prev || {}), [parentId]: { ...(prev[parentId] || {}), submitting: true } }))
    pendingPostsRef.current.add(postKey)
    try {
      const target = resolveCommentTarget(detailRequest)
      if (!target?.targetId) return
      const payload = { targetType: target.targetType, targetId: target.targetId, content: text }
      payload.isSpoiler = !!box.isSpoiler
      if (box.recommendedSeries?.id || box.recommendedSeries?.slug) {
        if (box.recommendedSeries.id) payload.recommendedSeriesId = box.recommendedSeries.id
        payload.recommendedSeriesSlug = box.recommendedSeries.slug
        payload.recommendedSeriesTitle = box.recommendedSeries.title
        payload.recommendedSeriesCoverUrl = getRecommendedSeriesCover(box.recommendedSeries)
      }
      // If a specific reply target is set (replying to a reply), use that id as parentId
      if (box.replyTargetId) payload.parentId = box.replyTargetId
      else if (parentId) payload.parentId = parentId
      const res = await api.post('comments', '', payload)
      const created = res && res.data && res.data.comment ? res.data.comment : (res && res.comment) || null

      let newComment = null
      if (created) {
        const createdId = String(created.id ?? created._id ?? '')
        try { if (createdId) processedCommentIdsRef.current.add(createdId) } catch { /* noop */ }
        newComment = {
          id: created.id ?? created._id,
          content: created.content,
          author: buildOptimisticAuthor(created.author, user),
          createdAt: created.createdAt || new Date().toISOString(),
          isSpoiler: !!created.isSpoiler,
          recommendedSeries: normalizeRecommendedSeries({ ...(created.recommendedSeries || {}), ...(box.recommendedSeries || {}) }),
          likesCount: 0
        }
      }

      // Decide the actual parent id to attach this reply to: prefer backend's created.parentId, then payload, then caller parentId
      const actualParentId = (created && (created.parentId || created.parent_id)) || payload.parentId || parentId
      if (newComment && actualParentId) {
        setDetailComments(prev => {
          const nowList = prev || []

          // Función recursiva para verificar si un comentario existe en cualquier nivel
          const existsInTree = (comments) => {
            for (const cc of comments) {
              if (!cc) continue
              if (String(cc.id ?? cc._id) === String(newComment.id ?? newComment._id)) return true
              if (Array.isArray(cc.replies) && existsInTree(cc.replies)) return true
            }
            return false
          }

          // If this comment already exists (e.g. inserted by SSE), skip inserting to avoid duplicates
          if (existsInTree(nowList)) return prev

          // Función recursiva para buscar e insertar en cualquier nivel de profundidad
          const insertIntoTree = (comments) => {
            for (let i = 0; i < comments.length; i++) {
              const c = comments[i]
              if (!c) continue
              const cid = String(c.id ?? c._id)

              // Si encontramos el parent en este nivel, insertar aquí
              if (cid === String(actualParentId)) {
                const nextReplies = Array.isArray(c.replies) ? c.replies.slice() : []
                nextReplies.push(newComment)
                comments[i] = { ...c, replies: nextReplies }
                return true
              }

              // Si este comentario tiene respuestas, buscar recursivamente
              if (Array.isArray(c.replies) && c.replies.length > 0) {
                const repliesCopy = c.replies.slice()
                if (insertIntoTree(repliesCopy)) {
                  comments[i] = { ...c, replies: repliesCopy }
                  return true
                }
              }
            }
            return false
          }

          const resultList = nowList.slice()
          const inserted = insertIntoTree(resultList)

          // Si no se insertó, devolver estado anterior (se recargará después)
          return inserted ? resultList : nowList
        })
        try { processedCommentIdsRef.current.add(String(newComment.id ?? newComment._id ?? '')) } catch { /* noop */ }
        // ensure replies are visible so the newly posted reply is shown
        try { setRepliesVisible(prev => ({ ...prev, [String(actualParentId)]: true })) } catch { /* noop */ }
      }

      // Fallback: si tras un pequeño retraso la respuesta no aparece en el estado local,
      // forzar recarga completa de comentarios para sincronizar (maneja casos donde
      // las replies del padre no estaban cargadas y no pudimos insertar localmente).
      if (created) {
        setTimeout(async () => {
          try {
            // Función recursiva para buscar en todo el árbol
            const existsInTree = (comments) => {
              for (const cc of comments) {
                if (!cc) continue
                if (String(cc.id ?? cc._id) === String(created.id ?? created._id)) return true
                if (Array.isArray(cc.replies) && existsInTree(cc.replies)) return true
              }
              return false
            }

            const existsNow = existsInTree(detailComments || [])
            if (!existsNow && detailRequest && detailRequest.id) {
              // Intentar resolver el top-level parent del parentId (si fue reply a una reply)
              try {
                const rootId = await resolveRootParentId(payload.parentId)
                if (rootId) {
                  await fetchRepliesPage(rootId, 1)
                  try { setRepliesVisible(prev => ({ ...prev, [String(rootId)]: true })) } catch { /* noop */ }
                  return
                }
              } catch { /* noop */ }
              // si no pudimos resolver, recargar lista completa como último recurso
              fetchTargetComments(1, detailCommentsPagination?.limit || 50).catch(() => { })
            }
          } catch { /* noop */ }
        }, 300)
      }

      // limpiar caja
      setReplyBoxes(prev => ({ ...(prev || {}), [parentId]: { ...(prev[parentId] || {}), text: '', open: false, submitting: false, success: true, replyTargetId: null } }))
      setTimeout(() => setReplyBoxes(prev => ({ ...(prev || {}), [parentId]: { ...(prev[parentId] || {}), success: false } })), 1400)
    } catch (err) {
      if (err && err.status === 401) { openLogin(); return }
      console.warn('Error enviando respuesta', err)
    } finally {
      setReplyBoxes(prev => ({ ...(prev || {}), [parentId]: { ...(prev[parentId] || {}), submitting: false } }))
      pendingPostsRef.current.delete(postKey)
    }
  }

  // Obtener respuestas de un comentario desde el backend
  const fetchCommentReplies = async (commentId, page = 1, limit = 10) => {
    try {
      const qs = `?page=${page}&limit=${limit}`
      const res = await api.get('comments', `${commentId}/replies${qs}`)
      let replies = []
      if (res && res.data && Array.isArray(res.data.replies)) replies = res.data.replies
      else if (res && Array.isArray(res.replies)) replies = res.replies
      if (!Array.isArray(replies)) return []
      const normalizedReplies = replies.map(normalizeApiComment)
      fetchCommentEmojiReactions(normalizedReplies)
      return normalizedReplies
    } catch {
      // ignore errors for replies
      return []
    }
  }

  // Resolver el id del top-level parent (root) dado un parentId que puede apuntar a una reply
  const resolveRootParentId = async (parentId) => {
    try {
      if (!parentId) return null
      let pid = String(parentId)
      // evitar loops infinitos - limitar profundidad
      for (let i = 0; i < 6; i++) {
        try {
          const res = await api.get('comments', pid)
          const comment = (res && res.data && res.data.comment) ? res.data.comment : (res && res.comment) || null
          if (!comment) return pid
          const p = comment.parentId ?? comment.parent_id ?? null
          if (!p) {
            // este comentario es top-level
            return String(comment.id ?? comment._id ?? pid)
          }
          // subir un nivel
          pid = String(p)
        } catch {
          return null
        }
      }
      return null
    } catch { return null }
  }

  // Cargar respuestas para los comentarios que tienen repliesCount > 0
  const loadRepliesForComments = async (comments) => {
    if (!Array.isArray(comments) || comments.length === 0) return
    const withReplies = comments.slice()
    await Promise.all(withReplies.map(async (c, idx) => {
      try {
        const rc = c.repliesCount || c.replies_count || 0
        if (rc && rc > 0) {
          // cargar sólo la primera página para habilitar paginado
          const limit = Math.min(rc, REPLIES_PAGE_LIMIT)
          const replies = await fetchCommentReplies(c.id ?? c._id, 1, limit)
          withReplies[idx] = { ...c, replies }
          setReplyPages(prev => ({ ...(prev || {}), [String(c.id ?? c._id)]: { page: 1, totalPages: Math.max(1, Math.ceil(rc / REPLIES_PAGE_LIMIT)), limit: REPLIES_PAGE_LIMIT } }))
        }
      } catch { /* noop */ }
    }))
    setDetailComments(prev => {
      // merge replies into current comments preserving order
      const byId = new Map((prev || []).map(x => [String(x.id ?? x._id), x]))
      for (const c of withReplies) {
        const key = String(c.id ?? c._id)
        if (byId.has(key)) {
          byId.set(key, { ...byId.get(key), replies: c.replies })
        }
      }
      return maybeSortComments(Array.from(byId.values()))
    })
    // asegurar que las respuestas se muestran si hay 4 o menos, se ocultan si hay 5+
    setRepliesVisible(prev => {
      const next = { ...prev };
      (comments || []).forEach(c => {
        const key = String(c.id ?? c._id)
        const rc = c.repliesCount || c.replies_count || (Array.isArray(c.replies) ? c.replies.length : 0)
        if (rc > 0 && typeof next[key] === 'undefined') {
          next[key] = rc < 5
        }
      })
      return next
    })
  }

  // Buscar sugerencias de usuario para autocompletado de menciones
  const fetchUserSuggestions = async (q) => {
    if (!q || String(q).trim().length === 0) return []
    try {
      const res = await api.get('users', `search?query=${encodeURIComponent(q)}`)
      // aceptar varias posibles formas de respuesta
      const users = (res && res.data && res.data.users) || res.users || res.data || []
      if (!Array.isArray(users)) return []
      return users.map(u => ({ value: u.username || u.displayName || u.id, label: u.displayName || u.username }))
    } catch {
      return []
    }
  }

  // Reemplazar la mención parcial por la sugerencia seleccionada
  const applyMentionSuggestion = (username, target) => {
    try {
      if (target === 'main') {
        // reemplazar última @token en commentText
        setCommentText(prev => {
          const s = String(prev || '')
          return s.replace(/@([A-Za-z0-9_.-]*)$/, `@${username} `)
        })
      } else {
        // target es id de comentario
        setReplyBoxes(prev => ({ ...(prev || {}), [target]: { ...(prev[target] || {}), text: String((prev[target] && prev[target].text) || '').replace(/@([A-Za-z0-9_.-]*)$/, `@${username} `) } }))
      }
      // ocultar sugerencias
      setMentionSuggestions(prev => ({ ...(prev || {}), [String(target)]: { visible: false, items: [], query: '' } }))
    } catch { /* noop */ }
  }

  // Revisar si hay un token de mención al final del texto y buscar sugerencias
  // Debounced check for mention token to reduce API calls
  const checkForMentionToken = (text, target = 'main') => {
    try {
      if (mentionDebounceRef.current) clearTimeout(mentionDebounceRef.current)
      mentionDebounceRef.current = setTimeout(async () => {
        try {
          const m = String(text || '').match(/@([A-Za-z0-9_.-]{1,})$/)
          if (!m) {
            setMentionSuggestions(prev => ({ ...(prev || {}), [String(target)]: { visible: false, items: [], query: '' } }))
            return
          }
          const q = m[1]
          setMentionSuggestions(prev => ({ ...(prev || {}), [String(target)]: { visible: true, items: prev?.[String(target)]?.items || [], query: q } }))
          const items = await fetchUserSuggestions(q)
          setMentionSuggestions(prev => ({ ...(prev || {}), [String(target)]: { visible: items && items.length > 0, items, query: q } }))
        } catch { /* noop */ }
      }, 220)
    } catch { /* noop */ }
  }

  // Obtener página específica de replies para un comentario y anexar al state
  const fetchRepliesPage = async (commentId, page = 1, forceRefresh = false) => {
    const cacheKey = `${commentId}_${page}`

    // Verificar caché
    if (!forceRefresh && repliesCacheRef.current[cacheKey]) {
      return repliesCacheRef.current[cacheKey]
    }

    // Evitar peticiones duplicadas
    if (repliesLoadingState[String(commentId)]) return

    try {
      setRepliesLoadingState(prev => ({ ...prev, [String(commentId)]: true }))
      const limit = REPLIES_PAGE_LIMIT
      const replies = await fetchCommentReplies(commentId, page, limit)
      if (!Array.isArray(replies)) return

      // Guardar en caché
      repliesCacheRef.current[cacheKey] = replies

      setDetailComments(prev => {
        return (prev || []).map(c => {
          if (!c) return c
          if (String(c.id ?? c._id) === String(commentId)) {
            const nextReplies = Array.isArray(c.replies) ? c.replies.slice() : []
            // si page === 1 sustituimos, si >1 concatenamos
            if (page === 1) return { ...c, replies: maybeSortComments(replies) }
            return { ...c, replies: maybeSortComments([...nextReplies, ...replies]) }
          }
          return c
        })
      })
      setReplyPages(prev => ({ ...(prev || {}), [String(commentId)]: { ...(prev && prev[String(commentId)]), page } }))
      return replies
    } catch { /* noop */ } finally {
      setRepliesLoadingState(prev => ({ ...prev, [String(commentId)]: false }))
    }
  }

  // Renderizado recursivo de replies con colapso por profundidad
  const renderRepliesRecursive = (replies, parentId, depth = 1) => {
    if (!Array.isArray(replies) || replies.length === 0) return null
    const collapsed = depth > MAX_REPLY_DEPTH && (repliesCollapsedByDepth[String(parentId)] !== false)
    if (collapsed) {
      return (
        <div style={{ marginLeft: 16 + (depth * 24), marginTop: 8 }}>
          <Button
            size="xs"
            variant="outline"
            onClick={() => setRepliesCollapsedByDepth(prev => ({ ...(prev || {}), [String(parentId)]: false }))}
            styles={{
              root: {
                borderColor: 'rgba(var(--accent-cyan), 0.3)',
                color: 'rgb(var(--accent-cyan))',
                '&:hover': {
                  backgroundColor: 'rgba(var(--accent-cyan), 0.08)',
                  borderColor: 'rgb(var(--accent-cyan))'
                }
              }
            }}
          >
            <IconMessage size={14} style={{ marginRight: 4 }} />
            Mostrar hilo completo ({replies.length})
          </Button>
        </div>
      )
    }

    // Sangría progresiva: cada nivel tiene más indentación (reducida para mejor uso del espacio)
    const indentation = 12 + (depth * 20)

    return (
      <div style={{ marginLeft: indentation, marginTop: 20 }}>
        {replies.map(r => (
          <div key={r.id} ref={(el) => { try { if (el) commentNodesRef.current[String(r.id)] = el; else delete commentNodesRef.current[String(r.id)]; } catch { /* noop */ } }} style={{ willChange: 'transform', marginTop: 18, marginBottom: 10, position: 'relative' }}>
                    <UserBadges
              userStats={{
                streak: r.author?.streak || 0,
                totalChapters: r.author?.totalChapters || 0,
                comments: r.author?.comments || 0,
                nightReads: r.author?.nightReads || 0,
                maxChaptersPerHour: r.author?.maxChaptersPerHour || 0,
                ratings: r.author?.ratings || 0,
              }}
              maxBadges={3}
              size="compact"
              showTooltip={true}
            />
            <Card p={8} radius="md" className={r.author?.isPremium ? styles.vipCommentCard : undefined} style={{
              background: r.author?.isPremium
                ? 'linear-gradient(110deg, rgba(245, 158, 11, 0.025), rgba(245, 158, 11, 0.07), rgba(245, 158, 11, 0.025))'
                : 'rgba(0,0,0,0.02)',
              backgroundSize: r.author?.isPremium ? '220% 100%' : undefined,
              border: r.author?.isPremium
                ? '1px solid rgba(245, 158, 11, 0.25)'
                : '1px solid var(--border-color-subtle)',
              borderLeft: r.author?.isPremium
                ? '1px solid rgba(245, 158, 11, 0.25)'
                : `3px solid rgba(var(--accent-cyan), ${Math.max(0.2, 0.7 - depth * 0.12)})`,
              position: 'relative',
            }}>
              {/* Acción: menú pegado arriba a la derecha en replies */}
              <div style={{ position: 'absolute', top: 6, right: 6, zIndex: 5 }}>
                <CommentActionsMenu
                  compact
                  canEdit={canEditComment(r)}
                  canDelete={canDeleteComment(r)}
                  onEdit={() => openEditModal(r)}
                  onDelete={() => handleDeleteComment(r.id)}
                  onReport={() => openReportModal(r)}
                />
              </div>
              <Group spacing={8} align="flex-start">
                <ProfileAvatar
                  person={r.author}
                  src={getCommentAvatar(r.author)}
                  name={r.author?.displayName || r.author?.username || 'Usuario'}
                  color="initials"
                  allowedInitialsColors={['blue', 'red', 'cyan', 'indigo', 'pink', 'violet']}
                  radius="xl"
                  size={20}
                  style={{ border: '1px solid var(--accent-cyan-0-12)' }}
                />
                <div style={{ flex: 1 }}>
                  <Group position="apart" style={{ alignItems: 'center' }}>
                    <Text
                      size="xs"
                      fw={600}
                      className={r.author?.isPremium ? styles.vipUsername : undefined}
                      style={r.author?.isPremium ? undefined : { color: 'var(--text-color)' }}
                    >
                      {r.author?.displayName || r.author?.username}
                    </Text>
                    {r.author?.isPremium && <VipBadge compact />}
                    <Group spacing={6} style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
                      <LevelBadge experience={r.author?.experience} />
                      <Text size="xs" style={{ color: 'var(--dimmed-text)' }}>{formatTimeAgo(r.createdAt)}</Text>
                    </Group>
                  </Group>
                  <div style={{ marginTop: 6, color: 'var(--text-color)', wordBreak: 'break-word' }}>
                    <Text size="sm" component="span" className={styles.commentText}>
                      {renderTruncatedContent(r.content, r.id, 300)}
                    </Text>
                    {renderRecommendedSeries(r.recommendedSeries)}
                  </div>

                  {/* Botón Responder */}
                  <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Button
                      size="xs"
                      variant="subtle"
                      onClick={() => {
                        handleReply(r.author, parentId, r.id)
                        // Scroll suave al comentario después de un pequeño delay
                        setTimeout(() => {
                          try {
                            const node = commentNodesRef.current[String(r.id)]
                            if (node) node.scrollIntoView({ behavior: 'smooth', block: 'center' })
                          } catch { /* noop */ }
                        }, 100)
                      }}
                      styles={{
                        root: {
                          color: 'var(--dimmed-text)',
                          fontSize: '11px',
                          height: '20px',
                          padding: '0 8px',
                          '&:hover': {
                            color: 'rgb(var(--accent-cyan))',
                            background: 'rgba(var(--accent-cyan), 0.08)'
                          }
                        }
                      }}
                    >
                      <IconMessage size={12} style={{ marginRight: 4 }} />
                      Responder
                    </Button>
                    {depth >= MAX_REPLY_DEPTH && (
                      <Text size="xs" style={{ color: 'var(--dimmed-text)', fontStyle: 'italic' }}>
                        Nivel {depth}
                      </Text>
                    )}
                  </div>

                  {/* render replies of this reply recursively */}
                  {renderRepliesRecursive(r.replies || [], r.id, depth + 1)}
                </div>
              </Group>
            </Card>
          </div>
        ))}
        {/* Loading state */}
        {repliesLoadingState[String(parentId)] && (
          <div style={{ marginLeft: 12, marginTop: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Loader size="xs" color="cyan" />
            <Text size="xs" style={{ color: 'var(--dimmed-text)' }}>Cargando respuestas...</Text>
          </div>
        )}

        {/* paginado: si quedan páginas, mostrar botón */}
        {replyPages[String(parentId)] && replyPages[String(parentId)].page < (replyPages[String(parentId)].totalPages || 1) && !repliesLoadingState[String(parentId)] && (
          <div style={{ marginLeft: 12, marginTop: 8 }}>
            <Button
              size="xs"
              variant="subtle"
              onClick={async () => {
                const next = (replyPages[String(parentId)].page || 1) + 1
                await fetchRepliesPage(parentId, next)
              }}
              styles={{
                root: {
                  color: 'rgb(var(--accent-cyan))',
                  '&:hover': {
                    backgroundColor: 'rgba(var(--accent-cyan), 0.08)'
                  }
                }
              }}
            >
              <IconPlus size={12} style={{ marginRight: 4 }} />
              Cargar más respuestas
            </Button>
          </div>
        )}
      </div>
    )
  }

  useEffect(() => {
    if (isShowcase) {
      const preview = showcaseComment
        ? normalizeApiComment({ ...showcaseComment, replies: [] })
        : null
      setDetailComments(preview ? [preview] : [])
      setDetailCommentsLoading(false)
      setDetailCommentsPagination(null)
      setCommentError('')
      return
    }

    if (detailRequest && detailRequest.id) {
      if (isWall) wallInitialScrollDoneRef.current = false
      setDetailComments([])
      setDetailCommentsPage(1)
      // ordenar según configuración (Boost Temporal) en la carga inicial
      fetchTargetCommentsRef.current?.(1, 50)
      // Removed autofocus to prevent mobile keyboard from popping up
      // setTimeout(() => {
      //   try { if (commentInputRef.current && typeof commentInputRef.current.focus === 'function') commentInputRef.current.focus() } catch { void 0 }
      // }, 140)
    } else {
      setDetailComments([])
      setDetailCommentsPagination(null)
    }
  }, [detailRequest, isShowcase, showcaseComment, isWall])

  // En el muro las publicaciones se muestran de antiguas a nuevas. Después de
  // cargar la primera tanda, lleva al lector suavemente a la publicación más reciente.
  useEffect(() => {
    if (!isWall || wallInitialScrollDoneRef.current || detailComments.length === 0 || detailCommentsLoading) return
    const scrollToLatest = () => {
      try {
        const container = commentsContainerRef.current
        if (container && typeof container.scrollTo === 'function' && container.scrollHeight > container.clientHeight) {
          container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' })
        } else {
          window.scrollTo({ top: document.documentElement.scrollHeight, left: 0, behavior: 'smooth' })
        }
        wallInitialScrollDoneRef.current = true
      } catch { /* noop */ }
    }
    const frame = requestAnimationFrame(() => requestAnimationFrame(scrollToLatest))
    return () => cancelAnimationFrame(frame)
  }, [isWall, detailComments.length, detailCommentsLoading])

  // Hide the "Nuevo comentario" button when user scrolls back to top
  useEffect(() => {
    const onScroll = () => {
      try {
        const c = commentsContainerRef.current
        const nearTop = c && typeof c.scrollTop === 'number' ? (c.scrollTop <= 120) : ((window.scrollY || window.pageYOffset || 0) <= 120)
        if (nearTop && showNewCommentBtn) setShowNewCommentBtn(false)
      } catch { /* noop */ }
    }
    try { window.addEventListener('scroll', onScroll, { passive: true }) } catch { window.addEventListener('scroll', onScroll) }
    const c = commentsContainerRef.current
    if (c && c.addEventListener) try { c.addEventListener('scroll', onScroll, { passive: true }) } catch { c.addEventListener('scroll', onScroll) }
    return () => {
      try { window.removeEventListener('scroll', onScroll) } catch { /* noop */ }
      if (c && c.removeEventListener) try { c.removeEventListener('scroll', onScroll) } catch { /* noop */ }
    }
  }, [showNewCommentBtn])

  // Conectar SSE para recibir comentarios en tiempo real
  useEffect(() => {
    if (isShowcase) return
    if (!detailRequest || !detailRequest.id) return
    let es
    let onCreated
    let onReaction
    let onTyping
    try {
      const streamUrl = endpoint('comments', 'stream')
      try {
        es = new EventSource(streamUrl, { withCredentials: true })
      } catch {
        es = new EventSource(streamUrl)
      }
      onCreated = async (e) => {
        try {
          const data = JSON.parse(e.data)
          // Ignorar eventos ya procesados localmente (evita duplicados al crear respuestas)
          try {
            const evtId = String(data.id ?? data._id ?? '')
            if (evtId && processedCommentIdsRef.current && processedCommentIdsRef.current.has(evtId)) return
          } catch { /* noop */ }
          // Solo procesar si el evento corresponde a este request
          const target = resolveCommentTarget(detailRequest)
          if (data && target && data.targetType === target.targetType && String(data.targetId) === String(target.targetId)) {
            const sseAuthorFallback = user || (data.userId ? { id: data.userId } : null)
            const newC = {
              id: data.id,
              content: data.content,
              parentId: data.parentId ?? data.parent_id ?? null,
              author: buildOptimisticAuthor(data.author, sseAuthorFallback),
              createdAt: data.createdAt,
              isSpoiler: !!data.isSpoiler,
              recommendedSeries: normalizeRecommendedSeries(data.recommendedSeries),
              likesCount: 0
            }

            // If this is a reply, insert into the parent comment's replies instead of top-level
            let eventParentId = data.parentId ?? data.parent_id ?? null
            // If server SSE doesn't include parentId, try resolving it via GET /api/comments/:id
            if (!eventParentId) {
              try {
                const info = await api.get('comments', String(data.id))
                const commentInfo = (info && info.data && info.data.comment) ? info.data.comment : (info && info.comment) || null
                if (commentInfo) eventParentId = commentInfo.parentId ?? commentInfo.parent_id ?? null
              } catch { /* noop */ }
            }
            if (eventParentId) {
              setDetailComments(prev => {
                const list = prev || []
                // if a top-level comment already contains this reply, skip
                const already = list.some(c => (String(c.id ?? c._id) === String(eventParentId) && Array.isArray(c.replies) && c.replies.some(r => String(r.id) === String(data.id))) || (Array.isArray(c.replies) && c.replies.some(r => String(r.id) === String(data.id))))
                if (already) return prev

                // If parentId matches a top-level comment id, append to that comment's replies
                if (list.some(c => String(c.id ?? c._id) === String(eventParentId))) {
                  return list.map(c => {
                    const cid = String(c.id ?? c._id)
                    if (cid === String(eventParentId)) {
                      const nextReplies = Array.isArray(c.replies) ? c.replies.slice() : []
                      nextReplies.push(newC)
                      return { ...c, replies: maybeSortCommentsRef.current(nextReplies) }
                    }
                    return c
                  })
                }

                // Otherwise, find the top-level comment that contains a reply with id == eventParentId
                for (const c of list) {
                  if (Array.isArray(c.replies) && c.replies.some(r => String(r.id) === String(eventParentId))) {
                    return list.map(cc => {
                      if (String(cc.id ?? cc._id) !== String(c.id ?? c._id)) return cc
                      const nextReplies = Array.isArray(cc.replies) ? cc.replies.slice() : []
                      // insert after the matched reply
                      const idx = nextReplies.findIndex(r => String(r.id) === String(eventParentId))
                      if (idx === -1) {
                        nextReplies.push(newC)
                      } else {
                        nextReplies.splice(idx + 1, 0, newC)
                      }
                      return { ...cc, replies: maybeSortCommentsRef.current(nextReplies) }
                    })
                  }
                }

                // If we couldn't find the parent in current list, skip inserting to avoid creating a top-level duplicate.
                return list
              })
              try { const evtId = String(data.id ?? data._id ?? ''); if (evtId) processedCommentIdsRef.current.add(evtId) } catch { /* noop */ }
            } else {
              // top-level comment: normalize and insert using the same sorter (aplica Boost Temporal)
              try { const evtId = String(data.id ?? data._id ?? ''); if (evtId) processedCommentIdsRef.current.add(evtId) } catch { /* noop */ }
              const normalized = normalizeApiComment(newC)
              // Insert top-level comment only if it doesn't exist anywhere in current state
              setDetailComments(prev => {
                const now = prev || []
                const exists = now.some(cc => {
                  if (!cc) return false
                  if (String(cc.id ?? cc._id) === String(normalized.id)) return true
                  if (Array.isArray(cc.replies) && cc.replies.some(r => String(r.id) === String(normalized.id))) return true
                  return false
                })
                if (exists) return prev

                // detect if user is scrolled away from the top (reading "abajo")
                const c = commentsContainerRef.current
                const isNearTop = (() => {
                  try {
                    if (c && typeof c.scrollTop === 'number') {
                      if (isWall) return (c.scrollHeight - c.clientHeight - c.scrollTop) <= 120
                      return c.scrollTop <= 120
                    }
                    if (isWall) return (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 120)
                    return (window.scrollY || window.pageYOffset || 0) <= 120
                  } catch { return true }
                })()

                const next = isWall ? sortWallComments(dedupeComments([...now, normalized])) : maybeSortCommentsRef.current(dedupeComments([normalized, ...now]))
                const incomingAuthorId = normalized.author?.id ?? normalized.author?._id ?? normalized.author?.userId
                const isOwnComment = Boolean(currentUserId && incomingAuthorId && String(currentUserId) === String(incomingAuthorId))
                // Solo auto-bajar si es nuestro mensaje o ya estamos cerca del final.
                if (!isNearTop && !isOwnComment) {
                  latestIncomingCommentRef.current = String(normalized.id)
                  try { setShowNewCommentBtn(true) } catch { /* noop */ }
                } else {
                  // Desplazar después de pintar el nuevo mensaje cuando corresponde.
                  try { setShowNewCommentBtn(false) } catch { /* noop */ }
                  if (isWall) {
                    requestAnimationFrame(() => requestAnimationFrame(() => {
                      try {
                        if (c && typeof c.scrollTop === 'number') {
                          c.scrollTo({ top: c.scrollHeight, behavior: 'smooth' })
                        } else {
                          window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' })
                        }
                      } catch { /* noop */ }
                    }))
                  }
                }
                return next
              })
            }
          }
        } catch { /* noop */ }
      }
      es.addEventListener('comment.created', onCreated)
      onReaction = (e) => {
        try {
          const data = JSON.parse(e.data)
          if (!data) return
          const cid = String(data.commentId || data.id || data.comment_id || data.comment)
          if (!cid) return
          // Actualizar conteos de forma autoritativa según el backend
          setDetailComments(prev => maybeSortCommentsRef.current((prev || []).map(c => {
            if (!c) return c
            if (String(c.id ?? c._id) !== cid) return c
            const likes = typeof data.likesCount !== 'undefined' ? data.likesCount : (data.likes || c.likesCount || 0)
            const dislikes = typeof data.dislikesCount !== 'undefined' ? data.dislikesCount : (data.dislikes || c.dislikesCount || 0)
            return { ...c, likesCount: likes, dislikesCount: dislikes }
          })))

          if (data.emojiCounts) {
            setEmojiReactions(prev => ({ ...(prev || {}), [cid]: {
              ...(prev?.[cid] || {}), counts: data.emojiCounts,
              ...(user && String(data.userId) === String(user.id) ? { mine: data.myEmoji ?? null } : {}),
            } }))
          }

          // Si el evento incluye la reacción del viewer o userId, sincronizar userReactions
          const viewerReaction = data.viewerReaction || data.reaction || data.action
          const eventUserId = data.userId || data.user_id || null
          if (viewerReaction && user && String(eventUserId) === String(user.id)) {
            setUserReactions(prev => ({ ...(prev || {}), [cid]: viewerReaction }))
          }
        } catch { /* noop */ }
      }
      es.addEventListener('comment.reaction', onReaction)
      onTyping = (e) => {
        try {
          const data = JSON.parse(e.data)
          if (!data) return
          // reuse existing incoming typing handler
          typingHandlersRef.current.handleIncomingTyping?.(data)
        } catch { /* noop */ }
      }
      es.addEventListener('comment.typing', onTyping)
      es.addEventListener('open', () => { /* connection opened */ })
      es.addEventListener('error', () => {
        // EventSource reconecta automáticamente; mantener el stream activo.
      })
      // remove listeners on cleanup handled below
    } catch {
      // SSE no disponible - continuar sin comentarios en tiempo real
      // console.warn('SSE no disponible')
    }
    return () => { try { if (es) { es.removeEventListener('comment.created', onCreated); es.removeEventListener('comment.reaction', onReaction); es.removeEventListener('comment.typing', onTyping); es.close() } } catch { void 0 } }
  }, [detailRequest, user, isShowcase, currentUserId, isWall])

  // Manejar like / dislike con actualización optimista y envío a un endpoint tipo webhook
  const handleReaction = async (commentId, type) => {
    let prevReaction
    try {
      if (!user) { openLogin(); return }
      const cid = String(commentId)
      prevReaction = userReactions[cid]
      const other = type === 'like' ? 'dislike' : 'like'
      // si el usuario hace click sobre su misma reacción, la acción real a enviar es 'remove'
      const actionToSend = (prevReaction === type) ? 'remove' : type

      // compute optimistic counts update
      setDetailComments(prevComments => {
        return (prevComments || []).map(c => {
          if (!c) return c
          if (String(c.id ?? c._id) !== cid) return c
          const likes = Number(c.likesCount || 0)
          const dislikes = Number(c.dislikesCount || 0)
          let nl = likes
          let nd = dislikes
          if (prevReaction === type) {
            // remove existing reaction
            if (type === 'like') nl = Math.max(0, likes - 1)
            else nd = Math.max(0, dislikes - 1)
          } else {
            // add this reaction
            if (type === 'like') nl = likes + 1
            else nd = dislikes + 1
            // if previously had the other, remove it
            if (prevReaction === other) {
              if (other === 'like') nl = Math.max(0, nl - 1)
              else nd = Math.max(0, nd - 1)
            }
          }
          return { ...c, likesCount: nl, dislikesCount: nd }
        })
      })

      // apply optimistic reaction state
      setUserReactions(prev => {
        const next = { ...(prev || {}) }
        if (prev && prev[cid] === type) delete next[cid]
        else next[cid] = type
        return next
      })

      // Encolar la acción para persistirla en background (rate-limited)
      try {
        queueReaction(cid, actionToSend)
      } catch (e) {
        // fallback: revertir optimista y reintentar fetch completo
        try {
          const cidStr = String(commentId)
          setUserReactions(prevMap => {
            const next = { ...(prevMap || {}) }
            if (typeof prevReaction === 'undefined') delete next[cidStr]
            else next[cidStr] = prevReaction
            return next
          })
          if (detailRequest && detailRequest.id) fetchTargetComments(detailCommentsPage, detailCommentsPagination?.limit || 50)
        } catch { /* noop */ }
        console.warn('Error encolando reacción', e)
      }
    } catch (err) {
      // revertir optimista en error: restaurar la reacción previa
      try {
        const cid = String(commentId)
        setUserReactions(prevMap => {
          const next = { ...(prevMap || {}) }
          if (typeof prevReaction === 'undefined') {
            delete next[cid]
          } else {
            next[cid] = prevReaction
          }
          return next
        })
        // Re-fetch comment list to reconcile counts (simple fallback)
        if (detailRequest && detailRequest.id) fetchTargetComments(detailCommentsPage, detailCommentsPagination?.limit || 50)
      } catch { /* noop */ }
      if (err && err.status === 401) { openLogin(); return }
      console.warn('Error enviando reacción', err)
    }
  }

  const handlePollVote = async (commentId, optionId) => {
    try {
      if (!user) {
        openLogin()
        return
      }

      const cid = String(commentId)

      // Verificar si ya votó
      if (userPollVotes[cid]) {
        return
      }

      // Actualizar estado local inmediatamente (optimistic UI)
      setUserPollVotes(prev => ({
        ...prev,
        [cid]: optionId
      }))

      // Enviar voto al backend
      try {
        const res = await api.post('comments', `${commentId}/poll/vote`, { option_id: optionId })

        // Actualizar el comentario con los datos reales del servidor
        if (res && res.data && res.data.poll) {
          const pollData = res.data.poll

          // Actualizar el comentario en el state
          setDetailComments(prev => {
            return prev.map(comment => {
              if (String(comment.id ?? comment._id) === cid) {
                return {
                  ...comment,
                  poll: pollData
                }
              }
              return comment
            })
          })

          // Asegurar que el voto del usuario esté registrado
          setUserPollVotes(prev => ({
            ...prev,
            [cid]: pollData.user_voted_option_id
          }))
        }
      } catch (err) {
        // Revertir en caso de error
        setUserPollVotes(prev => {
          const next = { ...prev }
          delete next[cid]
          return next
        })

        if (err && err.status === 401) {
          openLogin()
          return
        }

        // Si el error es que ya votó, recargar el comentario para obtener el estado correcto
        if (err && err.message && err.message.includes('Ya has votado')) {
          try {
            const commentRes = await api.get('comments', cid)
            if (commentRes && commentRes.data && commentRes.data.comment) {
              const updatedComment = commentRes.data.comment

              // Actualizar el comentario en el state
              setDetailComments(prev => {
                return prev.map(comment => {
                  if (String(comment.id ?? comment._id) === cid) {
                    return {
                      ...comment,
                      poll: updatedComment.poll
                    }
                  }
                  return comment
                })
              })

              // Actualizar el voto del usuario
              if (updatedComment.poll && updatedComment.poll.user_voted_option_id) {
                setUserPollVotes(prev => ({
                  ...prev,
                  [cid]: updatedComment.poll.user_voted_option_id
                }))
              }
            }
          } catch (refreshErr) {
            console.warn('Error refrescando comentario', refreshErr)
          }
        } else {
          console.warn('Error enviando voto de encuesta', err)
        }
      }
    } catch (err) {
      if (err && err.status === 401) {
        openLogin()
        return
      }
      console.warn('Error en handlePollVote', err)
    }
  }

  const handleSubmitComment = async () => {
    // Validar detailRequest
    const target = resolveCommentTarget(detailRequest)
    const targetId = target?.targetId
    const targetType = target?.targetType

    if (!targetId) {
      console.error('No se puede enviar comentario: falta targetId');
      alert('Error: No se puede identificar el elemento a comentar');
      return;
    }

    // Validar que haya al menos contenido de texto O encuesta completa
    const hasValidText = commentText.trim().length >= MIN_COMMENT_LENGTH
    const hasValidPoll = isPollMode && pollQuestion.trim().length > 0 && pollOptions.filter(opt => opt.trim().length > 0).length >= 2

    if (!hasValidText && !hasValidPoll) {
      if (isPollMode) {
        alert('Completa la encuesta con una pregunta y al menos 2 opciones')
      } else {
        alert(`El comentario debe tener al menos ${MIN_COMMENT_LENGTH} caracteres`)
      }
      return
    }

    // Validar opciones de encuesta si está en modo encuesta
    if (isPollMode) {
      if (!pollQuestion.trim()) {
        alert('Debe escribir una pregunta para la encuesta')
        return
      }
      const validOptions = pollOptions.filter(opt => opt.trim().length > 0)
      if (validOptions.length < 2) {
        alert('Debe agregar al menos 2 opciones válidas para la encuesta')
        return
      }
    }

    setCommentSubmitting(true)
    setCommentError('')
    try {
      // Si hay encuesta, el contenido debe ser solo el texto adicional (si lo hay)
      // La pregunta de la encuesta NO debe duplicarse en el contenido
      let content = commentText.trim()

      const payload = {
        targetType: targetType,
        targetId: targetId,
        content: content || '' // Si no hay contenido pero hay encuesta, dejar vacío
      }

      if (recommendedSeries?.id || recommendedSeries?.slug) {
        if (recommendedSeries.id) payload.recommendedSeriesId = recommendedSeries.id
        payload.recommendedSeriesSlug = recommendedSeries.slug
        payload.recommendedSeriesTitle = recommendedSeries.title
        payload.recommendedSeriesCoverUrl = getRecommendedSeriesCover(recommendedSeries)
      }

      payload.isSpoiler = !!isSpoilerMode

      // Agregar datos de encuesta si está activo
      if (isPollMode && pollQuestion.trim()) {
        const validOptions = pollOptions.filter(opt => opt.trim().length > 0)
        if (validOptions.length >= 2) {
          payload.poll = {
            question: pollQuestion.trim(),
            options: validOptions.map(opt => opt.trim())
          }
        }
      }

      if (replyingTo && replyingTo.id) payload.parentId = replyingTo.id
      const res = await api.post('comments', '', payload)
      // Try to use backend response to add the created comment locally (optimistic and secure)
      const created = res && res.data && res.data.comment ? res.data.comment : (res && res.comment) || null

      if (created) {
        const newComment = {
          id: created.id,
          content: created.content,
          author: buildOptimisticAuthor(created.author, user),
          createdAt: created.createdAt || new Date().toISOString(),
          isSpoiler: !!created.isSpoiler,
          poll: created.poll || null,
          recommendedSeries: normalizeRecommendedSeries({ ...(created.recommendedSeries || {}), ...(recommendedSeries || {}) }),
          likesCount: 0
        }

        if (payload.parentId) {
          // agregar la respuesta al comentario padre en el state
          setDetailComments(prev => {
            return (prev || []).map(c => {
              if (!c) return c
              const cid = c.id ?? c._id
              if (String(cid) === String(payload.parentId)) {
                const nextReplies = Array.isArray(c.replies) ? c.replies.slice() : []
                // insertar la nueva respuesta al final (orden ascendente por createdAt en replies endpoint)
                nextReplies.push(newComment)
                return { ...c, replies: maybeSortComments(nextReplies) }
              }
              return c
            })
          })
          try { processedCommentIdsRef.current.add(String(newComment.id)) } catch { /* noop */ }
          // mostrar las respuestas del comentario padre tras responder
          try { setRepliesVisible(prev => ({ ...prev, [payload.parentId]: true })) } catch { /* noop */ }
        } else {
          // Prepend the newly created top-level comment and avoid re-sorting immediately
          setDetailComments(prev => isWall ? sortWallComments(dedupeComments([...(prev || []), newComment])) : dedupeComments([newComment, ...(prev || [])]))
          try { processedCommentIdsRef.current.add(String(newComment.id)) } catch { /* noop */ }
        }
      }

      setCommentText('')
      setRecommendedSeries(null)
      setCommentSuccess(true)
      if (isWall && created?.id) {
        requestAnimationFrame(() => {
          const node = commentNodesRef.current?.[String(created.id)]
          node?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        })
      }
      setIsSpoilerMode(false)
      setIsPollMode(false)
      setPollQuestion('')
      setPollOptions(['', ''])
      setTimeout(() => setCommentSuccess(false), 1400)
    } catch (err) {
      if (err && err.status === 401) { openLogin(); return }
      console.warn('Error enviando comentario', err)
      const code = err?.body?.code || err?.body?.error?.code
      const wallMessages = {
        RATE_LIMIT_MINUTE: lang === 'en' ? 'Wait a minute before posting again.' : 'Espera un minuto antes de publicar otra vez',
        RATE_LIMIT_DAILY: lang === 'en' ? 'You reached today&apos;s posting limit.' : 'Llegaste al límite de publicaciones de hoy',
        DUPLICATE_COMMENT: lang === 'en' ? 'You already posted this.' : 'Ya publicaste eso',
        CONTENT_TOO_LONG: lang === 'en' ? 'Maximum 500 characters.' : 'Máximo 500 caracteres',
        CONTENT_EMPTY: lang === 'en' ? 'Write a message before posting.' : 'Escribe un mensaje antes de publicar',
        FIELD_NOT_ALLOWED: lang === 'en' ? 'Some submitted fields are not available.' : 'Algunos campos enviados no están disponibles.'
      }
      setCommentError(isWall && wallMessages[code]
        ? wallMessages[code]
        : (err?.message || 'No se pudo publicar el comentario'))
    } finally {
      setCommentSubmitting(false)
    }
  }

  const renderRecommendedSeries = (series) => {
    if (!series) return null
    const catalog = Array.isArray(catalogSeries) ? catalogSeries : []
    const catalogMatch = catalog.find((item) => {
      const seriesId = series.id ?? series.seriesId ?? series.series_id
      const itemId = item?.id ?? item?.seriesId ?? item?.series_id
      const matchesId = seriesId != null && itemId != null && String(itemId) === String(seriesId)
      const matchesSlug = series.slug && item?.slug &&
        String(item.slug).trim().toLowerCase() === String(series.slug).trim().toLowerCase()
      return matchesId || matchesSlug
    })
      || catalog.find((item) => {
        const title = normalizeSeriesTitle(series.title)
        return title && title === normalizeSeriesTitle(item?.title)
      })
    const slug = String(series.slug || catalogMatch?.slug || '').trim()
    const productionCovers = Array.isArray(fallbackRecommendationCovers[slug])
      ? fallbackRecommendationCovers[slug]
      : getRecommendedSeriesCovers({ coverUrl: fallbackRecommendationCovers[slug] })
    const coverUrls = [
      ...productionCovers,
      ...getRecommendedSeriesCovers(catalogMatch),
      ...getRecommendedSeriesCovers(series)
    ].filter((cover) => typeof cover === 'string' && cover.trim())
      .map((cover) => cover.trim())
      .map((cover) => normalizeImageUrl(cover.startsWith('//') ? `https:${cover}` : cover))
      .filter((cover) => typeof cover === 'string' && cover.trim())
      .filter((cover, index, covers) => covers.indexOf(cover) === index)
    if (!coverUrls.length || !slug) return null
    const title = series.title || catalogMatch?.title || 'Manhwa recomendado'

    return (
      <a
        href={`/manhwa/${slug}`}
        aria-label={`Abrir ${title}`}
        style={{
          display: 'block',
          width: 'fit-content',
          marginTop: 10,
          color: 'inherit',
          textDecoration: 'none',
          lineHeight: 0
        }}
      >
        <img
          src={coverUrls[0]}
          alt={title}
          onError={(event) => {
            const failedIndex = Number(event.currentTarget.dataset.coverIndex || 0)
            const nextIndex = failedIndex + 1
            if (nextIndex < coverUrls.length) {
              event.currentTarget.dataset.coverIndex = String(nextIndex)
              event.currentTarget.src = coverUrls[nextIndex]
            }
          }}
          style={{
            width: 92,
            height: 130,
            objectFit: 'cover',
            borderRadius: 7,
            display: 'block'
          }}
        />
      </a>
    )
  }

  const renderSeriesPickerCover = (series, width, height) => {
    const covers = getRecommendedSeriesCovers(series)
      .map((cover) => normalizeImageUrl(cover.startsWith('//') ? `https:${cover}` : cover))
      .filter(Boolean)
    if (!covers.length) return null

    return (
      <img
        src={covers[0]}
        alt={series.title || ''}
        onError={(event) => {
          const failedIndex = Number(event.currentTarget.dataset.coverIndex || 0)
          const nextIndex = failedIndex + 1
          if (nextIndex < covers.length) {
            event.currentTarget.dataset.coverIndex = String(nextIndex)
            event.currentTarget.src = covers[nextIndex]
          } else {
            event.currentTarget.style.display = 'none'
          }
        }}
        style={{ width, height, objectFit: 'cover', borderRadius: 6, display: 'block' }}
      />
    )
  }

  return (
    <div style={{
      marginTop: isShowcase ? 0 : 24,
      position: 'relative',
      width: '100%',
      minWidth: 0,
      boxSizing: 'border-box',
      paddingBottom: isWall ? wallComposerHeight : undefined
    }}>

      {/* Header con Contador Refinado */}
      {!isWall && !isShowcase && (
        <Group position="apart" mb="lg">
          <Group spacing={12}>
            <div style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              background: 'linear-gradient(135deg, var(--accent-cyan-0-15) 0%, var(--accent-cyan-0-05) 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '1px solid var(--accent-cyan-0-2)',
              boxShadow: '0 2px 8px var(--accent-cyan-0-1)'
            }}>
              <IconMessage size={22} color="rgb(var(--accent-cyan))" />
            </div>
            <div>
              <Text fw={700} size="lg" style={{ color: 'var(--text-color)', letterSpacing: '-0.01em' }}>
                {lang === 'en' ? 'Comments' : 'Comentarios'}
              </Text>
            </div>
          </Group>

          {detailComments.length > 0 && (
            <Badge
              size="lg"
              variant="filled"
              styles={{
                root: {
                  backgroundColor: 'var(--accent-cyan-0-1)',
                  color: 'rgb(var(--accent-cyan))',
                  border: '1px solid var(--accent-cyan-0-25)',
                  fontWeight: 600,
                  fontSize: '13px',
                  padding: '0 14px',
                  height: 28,
                  boxShadow: '0 2px 8px var(--accent-cyan-0-1)'
                }
              }}
            >
              {detailComments.length}
            </Badge>
          )}
        </Group>
      )}

      {commentError && (
        <Text c="red" size="sm" mb="md" role="alert">
          {commentError}
        </Text>
      )}

      {isWall && !user && (
        <div
          role="region"
          aria-label={lang === 'en' ? 'Sign in to comment' : 'Inicia sesión para comentar'}
          style={{
            position: 'fixed',
            left: 0,
            right: 0,
            bottom: `calc(env(safe-area-inset-bottom) + ${wallKeyboardOffset}px)`,
            width: '100%',
            maxWidth: 760,
            height: 72,
            margin: '0 auto',
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            borderRadius: '16px 16px 0 0',
            border: '1px solid var(--border-color-subtle)',
            borderBottom: 'none',
            background: 'color-mix(in srgb, var(--subtle-bg) 94%, transparent)',
            backdropFilter: 'blur(18px)',
            WebkitBackdropFilter: 'blur(18px)',
            zIndex: 40,
          }}
        >
          <Text size="sm" fw={600}>
            {lang === 'en' ? 'Sign in to comment' : 'Inicia sesión para comentar'}
          </Text>
          <Button
            radius="xl"
            onClick={openLogin}
            style={{ flexShrink: 0 }}
          >
            {lang === 'en' ? 'Sign in' : 'Iniciar sesión'}
          </Button>
        </div>
      )}

      {/* Input de Comentario Premium */}
      {!isShowcase && (
      <div ref={wallComposerRef} style={{
        display: isWall && !user ? 'none' : undefined,
        marginBottom: 28,
        order: isWall ? 3 : undefined,
        ...(isWall ? {
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: `calc(env(safe-area-inset-bottom) + ${wallKeyboardOffset}px)`,
          width: 'calc(100% - 24px)',
          maxWidth: 760,
          maxHeight: '30dvh',
          margin: '0 auto',
          borderRadius: '16px 16px 0 0',
          borderBottom: 'none',
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
          zIndex: 40,
          overflowY: 'auto',
          border: '1px solid var(--border-color-subtle)',
          borderBottom: 'none',
          background: 'color-mix(in srgb, var(--subtle-bg) 96%, transparent)',
        } : {}),
        padding: 16,
        background: 'linear-gradient(135deg, var(--subtle-bg-hover) 0%, var(--subtle-bg) 100%)',
        borderRadius: 16,
        border: `1px solid var(--border-color-subtle)`,
        boxShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.04), 0 2px 12px rgba(0, 0, 0, 0.03)',
        transition: 'all 0.3s ease',
        position: isWall ? 'fixed' : 'relative'
      }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          {user && (
            <ProfileAvatar
              person={user}
              fallbackUsername={username}
              src={currentUserAvatar}
              name={username || user?.username || user?.displayName || 'Usuario'}
              color="initials"
              allowedInitialsColors={['blue', 'red', 'cyan', 'indigo', 'pink', 'violet']}
              radius="xl"
              size={28}
              style={{
                border: '2px solid var(--accent-cyan-0-3)',
                boxShadow: '0 2px 8px rgba(0, 0, 0, 0.08)',
                flexShrink: 0
              }}
            />
          )}
          <div style={{ flex: 1 }}>
            <Textarea
              placeholder={isWall
                ? (lang === 'en' ? 'Write something on the wall...' : 'Escribe algo en el muro...')
                : (lang === 'en' ? 'Share your opinion about this series...' : 'Comparte tu opinión sobre esta serie...')}
              autosize
              minRows={isWall ? 1 : 3}
              maxRows={4}
              variant="unstyled"
              value={commentText}
              ref={commentInputRef}
              onKeyDown={(e) => {
                if (!isWall || e.key !== 'Enter' || e.shiftKey) return
                e.preventDefault()
                if (canSubmit && !commentSubmitting) handleSubmitComment()
              }}
              onChange={(e) => {
                setCommentText(e.currentTarget.value);
                checkForMentionToken(e.currentTarget.value, 'main');
                try {
                  const k = 'main'
                  if (typingDebounceRef.current[k]) clearTimeout(typingDebounceRef.current[k])
                  typingDebounceRef.current[k] = setTimeout(() => { try { sendTyping() } catch { /* noop */ }; try { delete typingDebounceRef.current[k] } catch { /* noop */ } }, 700)
                } catch { /* noop */ }
              }}
              maxLength={MAX_COMMENT_LENGTH}
              disabled={commentSubmitting}
              aria-busy={commentSubmitting}
              classNames={{ input: styles.commentComposerInput }}
            />
            {isWall && recommendedSeries && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                {renderRecommendedSeries(recommendedSeries)}
                <ActionIcon aria-label="Quitar portada" variant="subtle" color="red" onClick={() => setRecommendedSeries(null)}>
                  <IconX size={16} />
                </ActionIcon>
              </div>
            )}
            {isWall && seriesPickerOpen && !seriesPickerTarget && (
              <div style={{ marginTop: 10, padding: 10, border: '1px solid var(--border-color-subtle)', borderRadius: 12, background: 'transparent' }}>
                <TextInput autoFocus value={seriesSearch} onChange={(e) => setSeriesSearch(e.currentTarget.value)} placeholder={lang === 'en' ? 'Search a manhwa...' : 'Buscar un manhwa...'} styles={{ input: { paddingLeft: 12, background: 'transparent', color: 'var(--text-color)' } }} />
                {seriesSearching && <Text size="xs" c="dimmed" mt={6}>Buscando...</Text>}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 10, marginTop: 10, maxHeight: 230, overflowY: 'auto', padding: '2px 2px 8px', scrollbarWidth: 'thin' }}>
                  {seriesResults.map((series) => (
                    <button key={series.id} type="button" title={series.title} onClick={() => chooseRecommendedSeries(series)} style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'center', minWidth: 0, border: '1px solid var(--border-color-subtle)', borderRadius: 9, padding: 6, background: 'var(--subtle-bg)', color: 'var(--text-color)', cursor: 'pointer' }}>
                      {renderSeriesPickerCover(series, 68, 96)}
                      <span style={{ fontSize: 10, fontWeight: 600, width: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{series.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {typingCount > 0 && (
              <div style={{ marginTop: 8 }}>
                <Text size="sm" color="dimmed">{typingCount === 1 ? '1 persona está escribiendo...' : `${typingCount} personas están escribiendo...`}</Text>
              </div>
            )}
            {mentionSuggestions['main'] && mentionSuggestions['main'].visible && (
              <div style={{ position: 'relative' }}>
                <div style={{ position: 'absolute', left: 0, top: 6, background: 'var(--subtle-bg)', border: '1px solid var(--border-color-subtle)', borderRadius: 8, zIndex: 60, minWidth: 220, boxShadow: '0 6px 18px rgba(0,0,0,0.06)' }}>
                  {(mentionSuggestions['main'].items || []).map((it) => (
                    <div key={it.value} onMouseDown={(e) => { e.preventDefault(); applyMentionSuggestion(it.value, 'main') }} style={{ padding: '8px 10px', cursor: 'pointer' }}>
                      <div style={{ fontWeight: 600 }}>{it.label}</div>
                      <div style={{ fontSize: 12, color: 'var(--dimmed-text)' }}>@{it.value}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {replyingTo && (
              <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ background: 'var(--subtle-bg-hover)', padding: '6px 10px', borderRadius: 999, border: '1px solid var(--border-color-subtle)', color: 'var(--dimmed-text)', fontSize: 13 }}>
                  Respondiendo a <span style={{ color: 'rgb(var(--accent-cyan))' }}>@{replyingTo.username}</span>
                </div>
                <Button size="xs" variant="subtle" onClick={() => {
                  setReplyingTo(null)
                  setCommentText(prev => {
                    try {
                      const cur = String(prev || '')
                      const mention = `@${replyingTo.username} `
                      if (cur.startsWith(mention)) return cur.slice(mention.length)
                      return cur
                    } catch { return prev }
                  })
                }}>Cancelar</Button>
              </div>
            )}
          </div>
        </div>

        {/* Creador de Encuesta */}
        {isPollMode && (
          <div style={{
            marginTop: 12,
            padding: 20,
            background: 'linear-gradient(135deg, rgba(var(--accent-cyan), 0.04) 0%, rgba(var(--accent-cyan), 0.01) 100%)',
            borderRadius: 16,
            border: '1.5px solid rgba(var(--accent-cyan), 0.15)',
            boxShadow: '0 4px 12px rgba(var(--accent-cyan), 0.08)',
            transition: 'all 0.3s ease'
          }}>
            {/* Header */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginBottom: 16,
              paddingBottom: 12,
              borderBottom: '1px solid rgba(var(--accent-cyan), 0.1)'
            }}>
              <div style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'linear-gradient(135deg, rgba(var(--accent-cyan), 0.15) 0%, rgba(var(--accent-cyan), 0.05) 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 2px 8px rgba(var(--accent-cyan), 0.1)'
              }}>
                <IconChartBar size={20} style={{ color: 'rgb(var(--accent-cyan))' }} />
              </div>
              <Text size="sm" fw={600} style={{ color: 'var(--text-color)' }}>Crear Encuesta</Text>
            </div>

            {/* Pregunta */}
            <TextInput
              placeholder="Escribe tu pregunta..."
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              maxLength={300}
              styles={{
                root: { marginBottom: 14 },
                input: {
                  background: 'var(--card-bg)',
                  border: '1.5px solid var(--border-color-subtle)',
                  borderRadius: 10,
                  padding: '12px 14px',
                  fontSize: '14px',
                  fontWeight: 500,
                  color: 'var(--text-color)',
                  transition: 'all 0.2s ease',
                  '&:focus': {
                    borderColor: 'rgba(var(--accent-cyan), 0.5)',
                    boxShadow: '0 0 0 3px rgba(var(--accent-cyan), 0.1)'
                  },
                  '&::placeholder': {
                    color: 'var(--dimmed-text)',
                    opacity: 0.6
                  }
                }
              }}
            />

            {/* Opciones */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {pollOptions.map((option, index) => (
                <div key={index} style={{
                  display: 'flex',
                  gap: 10,
                  alignItems: 'center',
                  animation: 'fadeIn 0.3s ease'
                }}>
                  <div style={{
                    minWidth: 24,
                    height: 24,
                    borderRadius: 6,
                    background: 'rgba(var(--accent-cyan), 0.1)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '12px',
                    fontWeight: 600,
                    color: 'rgb(var(--accent-cyan))'
                  }}>
                    {index + 1}
                  </div>
                  <TextInput
                    placeholder={`Opción ${index + 1}`}
                    value={option}
                    onChange={(e) => {
                      const newOptions = [...pollOptions]
                      newOptions[index] = e.target.value
                      setPollOptions(newOptions)
                    }}
                    maxLength={150}
                    style={{ flex: 1 }}
                    styles={{
                      input: {
                        background: 'var(--card-bg)',
                        border: '1.5px solid var(--border-color-subtle)',
                        borderRadius: 10,
                        padding: '10px 12px',
                        fontSize: '13px',
                        color: 'var(--text-color)',
                        transition: 'all 0.2s ease',
                        '&:focus': {
                          borderColor: 'rgba(var(--accent-cyan), 0.5)',
                          boxShadow: '0 0 0 3px rgba(var(--accent-cyan), 0.1)'
                        },
                        '&::placeholder': {
                          color: 'var(--dimmed-text)',
                          opacity: 0.5
                        }
                      }
                    }}
                  />
                  {/* Botón eliminar (solo si hay más de 2 opciones) */}
                  {pollOptions.length > 2 && (
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      size="md"
                      onClick={() => {
                        setPollOptions(pollOptions.filter((_, i) => i !== index))
                      }}
                      style={{
                        transition: 'all 0.2s ease',
                        borderRadius: 8
                      }}
                    >
                      <IconX size={16} />
                    </ActionIcon>
                  )}
                </div>
              ))}
            </div>

            {/* Botón agregar opción */}
            {pollOptions.length < 5 && (
              <Button
                variant="light"
                size="xs"
                leftSection={<IconPlus size={14} />}
                onClick={() => setPollOptions([...pollOptions, ''])}
                mt={12}
                styles={{
                  root: {
                    background: 'rgba(var(--accent-cyan), 0.08)',
                    color: 'rgb(var(--accent-cyan))',
                    border: '1.5px dashed rgba(var(--accent-cyan), 0.3)',
                    borderRadius: 8,
                    fontWeight: 600,
                    fontSize: '12px',
                    padding: '8px 14px',
                    height: 'auto',
                    transition: 'all 0.2s ease',
                    '&:hover': {
                      background: 'rgba(var(--accent-cyan), 0.12)',
                      borderColor: 'rgba(var(--accent-cyan), 0.5)',
                      transform: 'translateY(-1px)'
                    }
                  }
                }}
              >
                Agregar opción
              </Button>
            )}

            {/* Info */}
            <div style={{
              marginTop: 14,
              paddingTop: 14,
              borderTop: '1px solid rgba(var(--accent-cyan), 0.1)',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}>
              <div style={{
                width: 4,
                height: 4,
                borderRadius: '50%',
                background: 'rgba(var(--accent-cyan), 0.5)'
              }} />
              <Text size="xs" c="dimmed" style={{ fontSize: '11px', lineHeight: 1.4 }}>
                Mínimo 2 opciones, máximo 5. Los votos son permanentes.
              </Text>
            </div>
          </div>
        )}

        {/* Nota: loader global eliminado; el loader permanece en el botón */}

        {/* Divider sutil */}
        <div style={{
          height: 1,
          background: 'linear-gradient(90deg, transparent, var(--border-color-subtle), transparent)',
          margin: '12px 0'
        }} />

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flex: 1, minWidth: 0, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <Tooltip label={isSpoilerMode ? "Quitar spoiler" : "Marcar como spoiler"} withArrow>
                <ActionIcon
                  variant="light"
                  size="lg"
                  onClick={() => setIsSpoilerMode(s => !s)}
                  style={{
                    background: isSpoilerMode ? 'rgba(251, 191, 36, 0.12)' : 'transparent',
                    color: isSpoilerMode ? 'rgb(251, 191, 36)' : 'var(--dimmed-text)',
                    border: isSpoilerMode ? '1.5px solid rgba(251, 191, 36, 0.3)' : '1.5px solid var(--border-color-subtle)',
                    borderRadius: 8,
                    transition: 'all 0.2s ease'
                  }}
                >
                  {isSpoilerMode ? <IconEyeOff size={18} /> : <IconEye size={18} />}
                </ActionIcon>
              </Tooltip>
              <Tooltip label={isPollMode ? "Quitar encuesta" : "Agregar encuesta"} withArrow>
                <ActionIcon
                  variant="light"
                  size="lg"
                  onClick={() => {
                    setIsPollMode(s => !s)
                    if (!isPollMode) {
                      setPollQuestion('')
                      setPollOptions(['', ''])
                    }
                  }}
                  style={{
                    background: isPollMode ? 'rgba(var(--accent-cyan), 0.12)' : 'transparent',
                    color: isPollMode ? 'rgb(var(--accent-cyan))' : 'var(--dimmed-text)',
                    border: isPollMode ? '1.5px solid rgba(var(--accent-cyan), 0.3)' : '1.5px solid var(--border-color-subtle)',
                    borderRadius: 8,
                    transition: 'all 0.2s ease'
                  }}
                >
                  <IconChartBar size={18} />
                </ActionIcon>
              </Tooltip>
              {isWall && <Tooltip label={lang === 'en' ? 'Recommend a manhwa' : 'Recomendar un manhwa'} withArrow>
                <ActionIcon variant="light" size="lg" onClick={() => { setSeriesPickerTarget(null); setSeriesPickerOpen((open) => !open) }} style={{ color: recommendedSeries ? 'rgb(var(--accent-cyan))' : 'var(--dimmed-text)', borderRadius: 8 }}>
                  <IconBook size={18} />
                </ActionIcon>
              </Tooltip>}
            </div>

            {isTooShort && trimmedLength > 0 && (
              <Text size="xs" style={{
                color: 'rgb(var(--accent-amber))',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                marginLeft: 6
              }}>
                <IconAlertCircle size={12} />
                Mín. {MIN_COMMENT_LENGTH} caracteres
              </Text>
            )}
            {isTooLong && (
              <Text size="xs" style={{
                color: 'rgb(var(--accent-red))',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                marginLeft: 6
              }}>
                <IconAlertCircle size={12} />
                Límite excedido
              </Text>
            )}
            {isWall && trimmedLength >= 400 && (
              <Text size="xs" c="dimmed" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
                {trimmedLength}/500
              </Text>
            )}
          </div>

          <Button
            size="sm"
            radius="xl"
            leftSection={<IconSend size={15} style={{ marginRight: -2 }} />}
            onClick={async () => { if (!user) { openLogin(); return } await handleSubmitComment() }}
            disabled={user ? (!canSubmit || commentSubmitting) : false}
            loading={commentSubmitting}
            style={{
              background: !user
                ? 'linear-gradient(135deg, rgb(var(--accent-cyan)) 0%, rgba(var(--accent-cyan), 0.9) 100%)'
                : (canSubmit && !commentSubmitting
                  ? 'linear-gradient(135deg, rgb(var(--accent-cyan)) 0%, rgba(var(--accent-cyan), 0.9) 100%)'
                  : 'var(--subtle-bg-hover)'),
              color: !user ? '#ffffff' : (canSubmit ? '#ffffff' : 'var(--dimmed-text)'),
              border: 'none',
              fontWeight: 600,
              padding: '0 16px',
              height: 36,
              flexShrink: 0,
              marginLeft: 8,
              boxShadow: (canSubmit || !user) ? '0 6px 16px rgba(6,182,212,0.12)' : 'none',
              transition: 'transform 120ms ease, box-shadow 120ms ease'
            }}
          >
            {commentSubmitting ? 'Enviando...' : (commentSuccess ? (
              <>
                <IconCheck size={14} style={{ marginRight: 8, color: 'rgb(var(--accent-green))' }} />
                Publicado
              </>
            ) : (!user ? 'Iniciar sesión' : 'Publicar'))}
          </Button>
        </div>
      </div>
      )}

      {/* Filtros de Comentarios */}
      {!isWall && !isShowcase && detailComments.length > 0 && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '16px 0',
          borderBottom: '1px solid var(--border-color-subtle)',
          marginTop: 8
        }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button
              variant={commentFilter === 'newest' ? 'filled' : 'subtle'}
              size="xs"
              onClick={() => setCommentFilter('newest')}
              styles={{
                root: {
                  background: commentFilter === 'newest' ? 'linear-gradient(135deg, rgb(var(--accent-cyan)) 0%, rgba(var(--accent-cyan), 0.9) 100%)' : 'transparent',
                  color: commentFilter === 'newest' ? '#ffffff' : 'var(--dimmed-text)',
                  borderRadius: 8,
                  fontWeight: 600,
                  fontSize: '12px',
                  padding: commentFilter === 'newest' ? '6px 12px' : '6px 8px',
                  height: 30,
                  transition: 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                  transform: 'scale(1)',
                  '&:hover': {
                    background: commentFilter === 'newest' ? 'linear-gradient(135deg, rgb(var(--accent-cyan)) 0%, rgba(var(--accent-cyan), 0.85) 100%)' : 'var(--subtle-bg)',
                    transform: 'scale(1.05)'
                  }
                }
              }}
            >
              <div style={{
                display: 'flex',
                alignItems: 'center',
                transition: 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)'
              }}>
                <IconSparkles size={16} style={{
                  transition: 'margin-right 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                  marginRight: commentFilter === 'newest' ? 6 : 0
                }} />
                <span style={{
                  maxWidth: commentFilter === 'newest' ? '100px' : '0',
                  overflow: 'hidden',
                  opacity: commentFilter === 'newest' ? 1 : 0,
                  transition: 'max-width 0.4s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease',
                  whiteSpace: 'nowrap'
                }}>
                  Más nuevos
                </span>
              </div>
            </Button>
            <Button
              variant={commentFilter === 'popular' ? 'filled' : 'subtle'}
              size="xs"
              onClick={() => setCommentFilter('popular')}
              styles={{
                root: {
                  background: commentFilter === 'popular' ? 'linear-gradient(135deg, rgb(var(--accent-cyan)) 0%, rgba(var(--accent-cyan), 0.9) 100%)' : 'transparent',
                  color: commentFilter === 'popular' ? '#ffffff' : 'var(--dimmed-text)',
                  borderRadius: 8,
                  fontWeight: 600,
                  fontSize: '12px',
                  padding: commentFilter === 'popular' ? '6px 12px' : '6px 8px',
                  height: 30,
                  transition: 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                  transform: 'scale(1)',
                  '&:hover': {
                    background: commentFilter === 'popular' ? 'linear-gradient(135deg, rgb(var(--accent-cyan)) 0%, rgba(var(--accent-cyan), 0.85) 100%)' : 'var(--subtle-bg)',
                    transform: 'scale(1.05)'
                  }
                }
              }}
            >
              <div style={{
                display: 'flex',
                alignItems: 'center',
                transition: 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)'
              }}>
                <IconTrendingUp size={16} style={{
                  transition: 'margin-right 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                  marginRight: commentFilter === 'popular' ? 6 : 0
                }} />
                <span style={{
                  maxWidth: commentFilter === 'popular' ? '100px' : '0',
                  overflow: 'hidden',
                  opacity: commentFilter === 'popular' ? 1 : 0,
                  transition: 'max-width 0.4s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease',
                  whiteSpace: 'nowrap'
                }}>
                  Populares
                </span>
              </div>
            </Button>
            <Button
              variant={commentFilter === 'oldest' ? 'filled' : 'subtle'}
              size="xs"
              onClick={() => setCommentFilter('oldest')}
              styles={{
                root: {
                  background: commentFilter === 'oldest' ? 'linear-gradient(135deg, rgb(var(--accent-cyan)) 0%, rgba(var(--accent-cyan), 0.9) 100%)' : 'transparent',
                  color: commentFilter === 'oldest' ? '#ffffff' : 'var(--dimmed-text)',
                  borderRadius: 8,
                  fontWeight: 600,
                  fontSize: '12px',
                  padding: commentFilter === 'oldest' ? '6px 12px' : '6px 8px',
                  height: 30,
                  transition: 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                  transform: 'scale(1)',
                  '&:hover': {
                    background: commentFilter === 'oldest' ? 'linear-gradient(135deg, rgb(var(--accent-cyan)) 0%, rgba(var(--accent-cyan), 0.85) 100%)' : 'var(--subtle-bg)',
                    transform: 'scale(1.05)'
                  }
                }
              }}
            >
              <div style={{
                display: 'flex',
                alignItems: 'center',
                transition: 'all 0.4s cubic-bezier(0.4, 0, 0.2, 1)'
              }}>
                <IconHistory size={16} style={{
                  transition: 'margin-right 0.4s cubic-bezier(0.4, 0, 0.2, 1)',
                  marginRight: commentFilter === 'oldest' ? 6 : 0
                }} />
                <span style={{
                  maxWidth: commentFilter === 'oldest' ? '100px' : '0',
                  overflow: 'hidden',
                  opacity: commentFilter === 'oldest' ? 1 : 0,
                  transition: 'max-width 0.4s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.3s ease',
                  whiteSpace: 'nowrap'
                }}>
                  Más antiguos
                </span>
              </div>
            </Button>
          </div>
        </div>
      )}

      {/* Listado de Comentarios */}
      {detailCommentsLoading ? (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '60px 0',
          gap: 12
        }}>
          <Loader size="md" color="cyan" variant="dots" />
          <Text size="sm" style={{ color: 'var(--dimmed-text)' }}>Cargando comentarios...</Text>
        </div>
      ) : (
        <div
          ref={commentsContainerRef}
          style={{
            overflowY: 'visible',
            paddingRight: 8,
            ...(isWall && detailComments.length === 0 ? {
              minHeight: 'calc(100dvh - 300px - env(safe-area-inset-bottom))',
              display: 'flex',
              alignItems: 'center',
            } : {}),
          }}
        >
          <Stack
            spacing={isWall ? 8 : 'md'}
            style={isWall && detailComments.length === 0 ? { width: '100%' } : undefined}
          >
            {detailComments.length === 0 && (
              <div style={{
                textAlign: 'center',
                padding: '60px 30px',
                background: 'linear-gradient(135deg, var(--subtle-bg-hover) 0%, transparent 100%)',
                borderRadius: 16,
                border: '1px dashed var(--border-color-subtle)'
              }}>
                <div style={{
                  width: 64,
                  height: 64,
                  borderRadius: 16,
                  background: 'var(--accent-cyan-0-08)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 16px'
                }}>
                  <IconMessage size={28} style={{ color: 'rgb(var(--accent-cyan))', opacity: 0.6 }} />
                </div>
                <Text fw={600} size="md" style={{ color: 'var(--text-color)', marginBottom: 6 }}>
                  {lang === 'en' ? 'No comments yet' : 'Sin comentarios aún'}
                </Text>
                <Text c="dimmed" size="sm" style={{ maxWidth: 280, margin: '0 auto' }}>
                  {isWall
                    ? (lang === 'en' ? 'Be the first to post on the wall!' : '¡Sé el primero en publicar en el muro!')
                    : (lang === 'en' ? 'Be the first to share your opinion about this series!' : '¡Sé el primero en compartir tu opinión sobre esta serie!')}
                </Text>
              </div>
            )}

            {(() => {
              // Filtrar y ordenar comentarios según el filtro seleccionado
              let filteredComments = isWall ? sortWallComments(detailComments) : [...detailComments]

              if (commentFilter === 'newest' && !isWall) {
                // Más nuevos primero (orden descendente por fecha)
                filteredComments.sort((a, b) => {
                  const dateA = new Date(a.createdAt || 0).getTime()
                  const dateB = new Date(b.createdAt || 0).getTime()
                  return dateB - dateA
                })
              } else if (commentFilter === 'popular') {
                // Más populares primero (por likes - dislikes)
                filteredComments.sort((a, b) => {
                  const scoreA = (a.likesCount || 0) - (a.dislikesCount || 0)
                  const scoreB = (b.likesCount || 0) - (b.dislikesCount || 0)
                  return scoreB - scoreA
                })
              } else if (commentFilter === 'oldest') {
                // Más antiguos primero (orden ascendente por fecha)
                filteredComments.sort((a, b) => {
                  const dateA = new Date(a.createdAt || 0).getTime()
                  const dateB = new Date(b.createdAt || 0).getTime()
                  return dateA - dateB
                })
              }

              return filteredComments.map((c, index) => (
                <div
                  key={c.id}
                  ref={(el) => { try { if (el) commentNodesRef.current[String(c.id)] = el; else delete commentNodesRef.current[String(c.id)]; } catch { /* noop */ } }}
                  style={{
                    willChange: 'transform',
                    position: 'relative',
                    marginTop: isWall ? 0 : (index === 0 ? 20 : 20)
                  }}
                >
                  <UserBadges
                    userStats={{
                      streak: c.author?.streak || 0,
                      totalChapters: c.author?.totalChapters || 0,
                      comments: c.author?.comments || 0,
                      nightReads: c.author?.nightReads || 0,
                      maxChaptersPerHour: c.author?.maxChaptersPerHour || 0,
                      ratings: c.author?.ratings || 0,
                    }}
                      maxBadges={isShowcase ? Number.MAX_SAFE_INTEGER : 3}
                      size="compact"
                      showTooltip={!isShowcase}
                      hiddenBadgeIds={isShowcase ? showcaseSettings.hiddenBadgeIds : undefined}
                    />
                  <Card
                    p={0}
                    radius="lg"
                    style={{
                      background: isShowcase && showcaseSettings.backgroundColor
                        ? showcaseSettings.backgroundColor
                        : c.author?.isPremium
                        ? 'linear-gradient(110deg, rgba(245, 158, 11, 0.025), rgba(245, 158, 11, 0.07), rgba(245, 158, 11, 0.025))'
                        : 'linear-gradient(135deg, var(--subtle-bg) 0%, rgba(var(--accent-cyan), 0.01) 100%)',
                      backgroundSize: c.author?.isPremium ? '220% 100%' : undefined,
                      border: c.author?.isPremium
                        ? '1px solid rgba(245, 158, 11, 0.25)'
                        : '1px solid var(--border-color-subtle)',
                      '--showcase-border-color': isShowcase
                        ? (showcaseSettings.borderColor || (c.author?.isPremium ? 'rgba(245, 158, 11, 0.25)' : 'var(--border-color-subtle)'))
                        : undefined,
                      '--showcase-text-color': isShowcase ? (showcaseSettings.textColor || 'var(--text-color)') : undefined,
                      transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                      '--vip-entry-delay': c.author?.isPremium ? `${index * 0.05}s` : undefined,
                      animation: c.author?.isPremium
                        ? undefined
                        : `fadeInUp 0.4s ease ${index * 0.05}s both`,
                    }}
                    className={`comment-card${c.author?.isPremium ? ` ${styles.vipCommentCard}` : ''}${isShowcase ? ` ${styles.showcaseCommentCard}` : ''}`}
                  >
                    
                    <div style={{
                      padding: '6px 10px',
                      position: 'relative',
                      zIndex: c.author?.isPremium ? 1 : undefined
                    }}>
                      {/* Acción: menú pegado arriba a la derecha */}
                      {!isShowcase && <div style={{ position: 'absolute', top: 8, right: 8, zIndex: 6 }}>
                        <CommentActionsMenu
                          canEdit={canEditComment(c)}
                          canDelete={canDeleteComment(c)}
                          onEdit={() => openEditModal(c)}
                          onDelete={() => handleDeleteComment(c.id)}
                          onReport={() => openReportModal(c)}
                        />
                      </div>}
                      {isShowcase && canEditShowcase && (
                        <div style={{ position: 'absolute', top: 7, right: 8, zIndex: 6 }}>
                          <ShowcaseEditor
                            settings={showcaseSettings}
                            reactions={showcaseReactions}
                            userStats={{ streak: c.author?.streak || 0, totalChapters: c.author?.totalChapters || 0, comments: c.author?.comments || 0, nightReads: c.author?.nightReads || 0, maxChaptersPerHour: c.author?.maxChaptersPerHour || 0, ratings: c.author?.ratings || 0 }}
                            onPreview={onShowcasePreview}
                            onSave={onShowcaseSave}
                          />
                        </div>
                      )}
                      <Group align="flex-start" spacing={14} style={{ flexWrap: 'nowrap' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <Group position="apart" mb={3} style={{ flexWrap: 'nowrap', alignItems: 'center' }}>
                            <Group spacing={8} style={{ flexWrap: 'nowrap', alignItems: 'center' }}>
                              <div style={{ position: 'relative' }}>
                                {isShowcase ? (
                                  <Avatar
                                    src={getCommentAvatar(c.author)}
                                    name={c.author?.displayName || c.author?.username || 'Usuario'}
                                    color="initials"
                                    allowedInitialsColors={['blue', 'red', 'cyan', 'indigo', 'pink', 'violet']}
                                    radius="xl"
                                    size={30}
                                    style={{ border: '2px solid var(--accent-cyan-0-25)', boxShadow: '0 3px 10px rgba(0, 0, 0, 0.08)' }}
                                  />
                                ) : (
                                  <ProfileAvatar
                                    person={c.author}
                                    src={getCommentAvatar(c.author)}
                                    name={c.author?.displayName || c.author?.username || 'Usuario'}
                                    color="initials"
                                    allowedInitialsColors={['blue', 'red', 'cyan', 'indigo', 'pink', 'violet']}
                                    radius="xl"
                                    size={30}
                                    style={{
                                      border: '2px solid var(--accent-cyan-0-25)',
                                      boxShadow: '0 3px 10px rgba(0, 0, 0, 0.08)'
                                    }}
                                  />
                                )}
                                {c.author?.isOnline && (
                                  <div style={{
                                    position: 'absolute',
                                    bottom: 0,
                                    right: 0,
                                    width: 10,
                                    height: 10,
                                    borderRadius: '50%',
                                    background: 'rgb(var(--accent-green))',
                                    border: '2px solid var(--subtle-bg)'
                                  }} />
                                )}
                              </div>

                              <Text
                                className={`${c.author?.isPremium ? styles.vipUsername : ''}${isShowcase ? ` ${styles.showcaseAuthorName}` : ''}`.trim()}
                                fw={600}
                                size="sm"
                                role={isShowcase ? undefined : 'button'}
                                tabIndex={isShowcase ? undefined : 0}
                                onClick={isShowcase ? undefined : () => handleReply(c.author, c.id ?? c._id)}
                                onKeyDown={isShowcase ? undefined : (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleReply(c.author, c.id ?? c._id) } }}
                                style={{
                                  color: isShowcase
                                    ? 'var(--showcase-text-color, var(--text-color))'
                                    : (c.author?.isPremium ? undefined : 'var(--text-color)'),
                                  cursor: isShowcase ? 'default' : 'pointer',
                                  transition: 'color 0.15s ease'
                                }}
                              >
                                {c.author?.displayName || c.author?.username}
                              </Text>
                              {c.author?.isPremium && <VipBadge />}
                            </Group>

                            <Group spacing={6} style={{ flexWrap: 'nowrap', alignItems: 'center', marginRight: isShowcase && canEditShowcase ? 28 : 0 }}>
                              <LevelBadge experience={c.author?.experience} />
                              {!isShowcase && <Text size="xs" style={{ color: 'var(--dimmed-text)', whiteSpace: 'nowrap' }}>{formatTimeAgo(c.createdAt, lang)}</Text>}
                            </Group>
                          </Group>

                          <div style={{ marginLeft: 19 }}>
                            {c.isSpoiler && isShowcase ? (
                              <Badge size="xs" color="orange" variant="light">
                                {lang === 'en' ? 'Spoiler hidden' : 'Spoiler oculto'}
                              </Badge>
                            ) : c.isSpoiler ? (
                              <div style={{ position: 'relative' }}>
                                <div
                                  onClick={() => toggleReveal(c.id)}
                                  style={{
                                    filter: revealedComments[c.id] ? 'none' : 'blur(4px)',
                                    transition: 'filter 220ms ease',
                                    cursor: revealedComments[c.id] ? 'text' : 'pointer'
                                  }}
                                >
                                  <Text
                                    size="sm"
                                    className={styles.commentText}
                                    style={{
                                      lineHeight: 1.35,
                                      color: 'var(--text-color)',
                                      opacity: 0.88,
                                      wordBreak: 'break-word'
                                    }}
                                  >
                                    {renderContentWithMentions(c.content, c.id)}
                                  </Text>
                                  {renderRecommendedSeries(c.recommendedSeries)}
                                </div>

                                {!revealedComments[c.id] && (
                                  <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => toggleReveal(c.id)}
                                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleReveal(c.id) } }}
                                    style={{
                                      position: 'absolute',
                                      top: 8,
                                      right: 8,
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      pointerEvents: 'auto'
                                    }}
                                  >
                                    <div style={{
                                      background: 'rgba(0,0,0,0.45)',
                                      color: '#fff',
                                      padding: '6px 10px',
                                      borderRadius: 999,
                                      display: 'flex',
                                      gap: 8,
                                      alignItems: 'center',
                                      fontSize: 13
                                    }}>
                                      <IconEye size={14} />
                                      Spoiler
                                    </div>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <>
                                <div style={{
                                  lineHeight: 1.35,
                                  color: isShowcase ? 'var(--showcase-text-color, var(--text-color))' : 'var(--text-color)',
                                  opacity: 0.88,
                                  wordBreak: 'break-word'
                                }}>
                                  <Text size="sm" component="span" className={styles.commentText}>
                                    {isShowcase ? c.content : renderTruncatedContent(c.content, c.id, 400)}
                                  </Text>
                                </div>
                                {renderRecommendedSeries(c.recommendedSeries)}

                                {/* Renderizado de encuesta */}
                                {c.poll && c.poll.options && (
                                  <div style={{ marginTop: 16, padding: 16, background: 'var(--subtle-bg)', borderRadius: 12, border: '1px solid var(--border-color-subtle)' }}>
                                    {/* Pregunta */}
                                    {c.poll.question && (
                                      <Text fw={600} size="sm" mb={12} className={styles.commentText} style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 8
                                      }}>
                                        <IconChartBar size={16} style={{ color: 'rgb(var(--accent-cyan))' }} />
                                        {c.poll.question}
                                      </Text>
                                    )}

                                    {/* Opciones */}
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                                      {c.poll.options.map((option) => {
                                        const commentId = String(c.id ?? c._id)
                                        const optionId = option.id
                                        const optionText = option.text || option

                                        // Usar datos del backend si están disponibles
                                        const hasVoted = c.poll.user_voted || userPollVotes[commentId]
                                        const userVotedOptionId = c.poll.user_voted_option_id || userPollVotes[commentId]
                                        const isUserChoice = userVotedOptionId === optionId

                                        // Los resultados solo se muestran si el usuario votó
                                        const voteCount = option.vote_count
                                        const percentage = option.percentage || 0

                                        return (
                                          <div
                                            key={optionId}
                                            onClick={isShowcase ? undefined : () => {
                                              if (!user) {
                                                openLogin()
                                                return
                                              }
                                              if (!hasVoted) {
                                                handlePollVote(commentId, optionId)
                                              }
                                            }}
                                            style={{
                                              padding: '10px 14px',
                                              borderRadius: 8,
                                              border: isUserChoice ? '1px solid rgb(var(--accent-cyan))' : '1px solid var(--border-color-subtle)',
                                              background: isUserChoice ? 'rgba(var(--accent-cyan), 0.1)' : 'var(--card-bg)',
                                              cursor: isShowcase || hasVoted ? 'default' : 'pointer',
                                              transition: 'all 0.2s ease',
                                              position: 'relative',
                                              overflow: 'hidden'
                                            }}
                                          >
                                            {/* Barra de progreso (solo visible después de votar) */}
                                            {hasVoted && voteCount !== null && (
                                              <div
                                                style={{
                                                  position: 'absolute',
                                                  left: 0,
                                                  top: 0,
                                                  height: '100%',
                                                  width: `${percentage || 0}%`,
                                                  background: isUserChoice
                                                    ? 'rgba(var(--accent-cyan), 0.2)'
                                                    : 'rgba(var(--accent-cyan), 0.08)',
                                                  transition: 'width 0.5s ease',
                                                  zIndex: 0
                                                }}
                                              />
                                            )}

                                            <div style={{ position: 'relative', zIndex: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                              <Text size="sm" className={styles.commentText} style={{ color: isUserChoice ? 'rgb(var(--accent-cyan))' : 'var(--text-color)' }}>
                                                {optionText}
                                              </Text>

                                              {/* Porcentaje (solo si ya votó) */}
                                              {hasVoted && voteCount !== null && (
                                                <Text size="sm" fw={600} style={{
                                                  color: isUserChoice ? 'rgb(var(--accent-cyan))' : 'var(--dimmed-text)'
                                                }}>
                                                  {percentage}%
                                                </Text>
                                              )}
                                            </div>
                                          </div>
                                        )
                                      })}
                                    </div>

                                    {/* Total de votos (solo si ya votó) */}
                                    {(() => {
                                      const hasVoted = c.poll.user_voted || userPollVotes[String(c.id ?? c._id)]
                                      const totalVotes = c.poll.total_votes || 0

                                      return hasVoted && c.poll.options.some(opt => opt.vote_count !== null) ? (
                                        <Text size="xs" c="dimmed" mt={8}>
                                          {totalVotes} voto{totalVotes !== 1 ? 's' : ''}
                                        </Text>
                                      ) : null
                                    })()}
                                  </div>
                                )}
                              </>
                            )}
                          </div>

                          {/* Acciones del comentario */}
                          <Group spacing={16} mt={4} style={{ marginLeft: 10, alignItems: 'center' }}>
                            {!isShowcase && <Text
                              size="xs"
                              role="button"
                              tabIndex={0}
                              onClick={() => handleReply(c.author, c.id ?? c._id)}
                              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleReply(c.author, c.id ?? c._id) } }}
                              style={{
                                color: 'var(--dimmed-text)',
                                cursor: 'pointer',
                                opacity: 0.6,
                                transition: 'all 0.2s ease'
                              }}
                            >
                              Responder
                            </Text>}

                            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
                              {isShowcase ? (
                                <Group gap={6} wrap="wrap" aria-label={lang === 'en' ? 'Comment reactions' : 'Reacciones del comentario'}>
                                  {[
                                    { key: 'like', label: 'Me gusta', icon: <IconThumbUp size={13} /> },
                                    { key: 'dislike', label: 'No me gusta', icon: <IconThumbDown size={13} /> },
                                    ...COMMENT_EMOJIS.map(({ emoji, label }) => ({ key: emoji, label, icon: <CommentReactionEmoji emoji={emoji} size={15} /> })),
                                  ].map(({ key, label, icon }) => {
                                    const count = Math.min(99, Math.max(0, Number(showcaseReactions?.[key]) || 0))
                                    if (count === 0) return null
                                    return (
                                      <Group key={key} gap={4} wrap="nowrap" aria-label={`${label}: ${count}`} style={{ padding: '3px 7px', border: '1px solid var(--border-color-subtle)', borderRadius: 999, background: 'var(--subtle-bg)', color: 'var(--dimmed-text)' }}>
                                        {icon}<Text size="xs" style={{ color: 'var(--dimmed-text)', fontWeight: 700 }}>{count}</Text>
                                      </Group>
                                    )
                                  })}
                                  {(c.repliesCount || 0) > 0 && <Group gap={4}><IconMessage size={13} style={{ color: 'var(--dimmed-text)' }} /><Text size="xs" style={{ color: 'var(--dimmed-text)' }}>{c.repliesCount}</Text></Group>}
                                </Group>
                              ) : (() => {
                                const commentId = String(c.id ?? c._id)
                                const selectedReaction = userReactions[commentId]
                                const emojiState = emojiReactions[commentId] || { counts: {}, mine: null }
                                const clearTimers = () => {
                                  if (emojiPressTimerRef.current) clearTimeout(emojiPressTimerRef.current)
                                  if (emojiHoverTimerRef.current) clearTimeout(emojiHoverTimerRef.current)
                                  if (emojiPickerCloseTimerRef.current) clearTimeout(emojiPickerCloseTimerRef.current)
                                  emojiPressTimerRef.current = null
                                  emojiHoverTimerRef.current = null
                                  emojiPickerCloseTimerRef.current = null
                                }
                                return (
                                  <div
                                    style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 5 }}
                                    onMouseEnter={() => {
                                      clearTimers()
                                      emojiHoverTimerRef.current = setTimeout(() => setEmojiPickerCommentId(commentId), 450)
                                    }}
                                    onMouseLeave={() => {
                                      if (emojiPressTimerRef.current) clearTimeout(emojiPressTimerRef.current)
                                      if (emojiHoverTimerRef.current) clearTimeout(emojiHoverTimerRef.current)
                                      emojiPressTimerRef.current = null
                                      emojiHoverTimerRef.current = null
                                      if (emojiPickerCloseTimerRef.current) clearTimeout(emojiPickerCloseTimerRef.current)
                                      emojiPickerCloseTimerRef.current = setTimeout(() => {
                                        setEmojiPickerCommentId(current => current === commentId ? null : current)
                                        emojiPickerCloseTimerRef.current = null
                                      }, 450)
                                    }}
                                  >
                                    <button
                                      type="button"
                                      aria-label="Me gusta; mantén presionado para más reacciones"
                                      aria-pressed={selectedReaction === 'like'}
                                      onClick={() => {
                                        if (suppressLikeClickRef.current) { suppressLikeClickRef.current = false; return }
                                        handleReaction(commentId, 'like')
                                      }}
                                      onTouchStart={() => {
                                        emojiLongPressFiredRef.current = false
                                        emojiTouchMovedRef.current = false
                                        emojiPressTimerRef.current = setTimeout(() => {
                                          emojiLongPressFiredRef.current = true
                                          suppressLikeClickRef.current = true
                                          setEmojiPickerCommentId(commentId)
                                        }, 500)
                                      }}
                                      onTouchMove={() => { emojiTouchMovedRef.current = true; clearTimers() }}
                                      onTouchEnd={(event) => {
                                        if (emojiPressTimerRef.current) clearTimeout(emojiPressTimerRef.current)
                                        emojiPressTimerRef.current = null
                                        if (!emojiLongPressFiredRef.current && !emojiTouchMovedRef.current) {
                                          event.preventDefault()
                                          handleReaction(commentId, 'like')
                                          suppressLikeClickRef.current = true
                                          setTimeout(() => { suppressLikeClickRef.current = false }, 500)
                                        }
                                      }}
                                      onKeyDown={(event) => {
                                        if (event.key === 'Escape') setEmojiPickerCommentId(null)
                                        if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); handleReaction(commentId, 'like') }
                                      }}
                                      style={{
                                        display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 7px',
                                        border: '1px solid rgba(255,255,255,0.05)', borderRadius: 8, cursor: 'pointer',
                                        color: selectedReaction === 'like' ? 'rgb(var(--accent-cyan))' : 'var(--dimmed-text)',
                                        background: selectedReaction === 'like' ? 'rgba(6,182,212,0.06)' : 'transparent',
                                        touchAction: 'pan-y', userSelect: 'none', WebkitUserSelect: 'none'
                                      }}
                                    >
                                      {selectedReaction === 'dislike' ? <IconThumbDown size={13} /> : <IconThumbUp size={13} />}
                                      <span style={{ fontSize: 12, fontWeight: 700 }}>{c.likesCount || 0}</span>
                                    </button>
                                    {COMMENT_EMOJIS.map(({ emoji, label }) => {
                                      const count = emojiState.counts?.[emoji] || 0
                                      if (!count) return null
                                      return <button key={emoji} type="button" aria-label={`${label}: ${count}`} onClick={() => handleEmojiReaction(commentId, emoji)} style={{ border: 0, padding: '2px 4px', borderRadius: 8, background: emojiState.mine === emoji ? 'rgba(6,182,212,0.1)' : 'transparent', cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap' }}><CommentReactionEmoji emoji={emoji} size={15} /> {count}</button>
                                    })}
                                    {emojiPickerCommentId === commentId && (
                                      <div role="dialog" aria-label="Elige una reacción" onMouseEnter={clearTimers} style={{ position: 'absolute', zIndex: 30, right: 0, bottom: 'calc(100% + 2px)', display: 'flex', alignItems: 'center', gap: 2, padding: '7px 8px', borderRadius: 18, border: '1px solid rgba(150,150,170,0.28)', background: 'var(--mantine-color-body, #17171b)', boxShadow: '0 8px 30px rgba(0,0,0,0.3)' }}>
                                        <button type="button" aria-label={selectedReaction === 'dislike' ? 'Quitar No me gusta' : 'No me gusta'} aria-pressed={selectedReaction === 'dislike'} onClick={() => { handleReaction(commentId, 'dislike'); setEmojiPickerCommentId(null) }} style={{ border: 0, background: 'transparent', padding: '4px 5px', borderRadius: 10, color: 'var(--dimmed-text)', cursor: 'pointer', fontSize: 19 }}>👎</button>
                                        <span aria-hidden style={{ width: 1, height: 20, background: 'rgba(150,150,170,0.25)', margin: '0 2px' }} />
                                        {COMMENT_EMOJIS.map(({ emoji, label }) => <button key={emoji} type="button" aria-label={label} aria-pressed={emojiState.mine === emoji} onClick={() => handleEmojiReaction(commentId, emoji)} style={{ border: 0, background: emojiState.mine === emoji ? 'rgba(6,182,212,0.13)' : 'transparent', padding: '4px 5px', borderRadius: 10, cursor: 'pointer', fontSize: 20 }}><CommentReactionEmoji emoji={emoji} size={22} /></button>)}
                                      </div>
                                    )}
                                  </div>
                                )
                              })()}
                            </div>
                          </Group>

                          {/* Respuestas (si las hay) */}
                          {!isShowcase && Array.isArray(c.replies) && c.replies.length > 0 && (
                            <div style={{ marginTop: 12, marginBottom: 1 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 22 }}>
                                <Button
                                  variant="subtle"
                                  size="xs"
                                  leftSection={repliesVisible[String(c.id ?? c._id)] ? <IconEyeOff size={14} /> : <IconEye size={14} />}
                                  rightSection={repliesLoadingState[String(c.id ?? c._id)] && <Loader size={12} />}
                                  onClick={() => toggleReplies(c.id ?? c._id)}
                                  disabled={repliesLoadingState[String(c.id ?? c._id)]}
                                  styles={{
                                    root: {
                                      paddingLeft: 8,
                                      paddingRight: 10,
                                      color: repliesVisible[String(c.id ?? c._id)] ? 'rgb(var(--accent-cyan))' : 'var(--dimmed-text)',
                                      backgroundColor: repliesVisible[String(c.id ?? c._id)] ? 'rgba(var(--accent-cyan), 0.05)' : 'transparent',
                                      '&:hover': {
                                        backgroundColor: 'rgba(var(--accent-cyan), 0.08)',
                                        color: 'rgb(var(--accent-cyan))'
                                      }
                                    }
                                  }}
                                >
                                  {repliesVisible[String(c.id ?? c._id)] ? `Ocultar ${c.replies.length} respuesta${c.replies.length > 1 ? 's' : ''}` : `Ver ${c.replies.length} respuesta${c.replies.length > 1 ? 's' : ''}`}
                                </Button>
                                {c.replies.length >= 5 && (
                                  <Text size="xs" style={{ color: 'var(--dimmed-text)', fontStyle: 'italic' }}>
                                    · Muchas respuestas
                                  </Text>
                                )}
                              </div>

                              {repliesVisible[String(c.id ?? c._id)] && renderRepliesRecursive(c.replies || [], c.id ?? c._id, 1)}
                            </div>
                          )}

                          {/* Caja de respuesta por comentario (input exclusivo) */}
                          {!isShowcase && replyBoxes[c.id ?? c._id]?.open && (
                            <div data-reply-box={String(c.id ?? c._id)} style={{ marginTop: 12, marginLeft: 0, marginRight: 0, width: '100%', boxSizing: 'border-box' }}>
                              <div style={{ borderLeft: '3px solid rgb(var(--accent-cyan))', paddingLeft: 12, background: 'linear-gradient(90deg, rgba(var(--accent-cyan),0.02), transparent)', borderRadius: 8 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <div style={{ background: 'var(--subtle-bg-hover)', padding: '6px 10px', borderRadius: 999, border: '1px solid var(--border-color-subtle)', color: 'var(--dimmed-text)', fontSize: 13 }}>
                                      Respondiendo a <span style={{ color: 'rgb(var(--accent-cyan))' }}>@{(replyBoxes[c.id]?.text || '').match(/^@([A-Za-z0-9_.-]+)/)?.[1] || c.author?.username}</span>
                                    </div>
                                  </div>
                                  <Button size="xs" variant="subtle" onClick={() => cancelReplyBox(c.id)}>Cerrar</Button>
                                </div>

                                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', width: '100%' }}>
                                  <div style={{ width: 0, flexShrink: 0 }} />
                                  <div style={{ flex: 1, minWidth: 0, width: '100%' }}>
                                    <Textarea
                                      placeholder="Escribe tu respuesta..."
                                      minRows={2}
                                      variant="unstyled"
                                      value={replyBoxes[c.id]?.text || ''}
                                      onChange={(e) => setReplyBoxTextWithMention(c.id, e.currentTarget.value)}
                                      maxLength={MAX_COMMENT_LENGTH}
                                      disabled={replyBoxes[c.id ?? c._id]?.submitting}
                                      style={{ width: '100%' }}
                                      styles={{ input: { fontSize: '13px', color: 'var(--text-color)', padding: '8px 12px', lineHeight: 1.5 } }}
                                      ref={(el) => { try { replyInputRefs.current[c.id ?? c._id] = el } catch { /* noop */ } }}
                                    />

                                    {replyBoxes[c.id]?.recommendedSeries && (
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        {renderRecommendedSeries(replyBoxes[c.id].recommendedSeries)}
                                        <ActionIcon aria-label="Quitar portada" variant="subtle" color="red" onClick={() => setReplyBoxes(prev => ({ ...(prev || {}), [c.id]: { ...(prev[c.id] || {}), recommendedSeries: null } }))}>
                                          <IconX size={15} />
                                        </ActionIcon>
                                      </div>
                                    )}
                                    {seriesPickerOpen && seriesPickerTarget === c.id && (
                                      <div style={{ marginTop: 8, padding: 8, border: '1px solid var(--border-color-subtle)', borderRadius: 10, background: 'transparent' }}>
                                        <TextInput autoFocus value={seriesSearch} onChange={(e) => setSeriesSearch(e.currentTarget.value)} placeholder="Buscar un manhwa..." styles={{ input: { paddingLeft: 12, background: 'transparent', color: 'var(--text-color)' } }} />
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(82px, 1fr))', gap: 9, marginTop: 9, maxHeight: 210, overflowY: 'auto', padding: '2px 2px 7px', scrollbarWidth: 'thin' }}>
                                          {seriesResults.map((series) => (
                                            <button key={series.id} type="button" title={series.title} onClick={() => chooseRecommendedSeries(series)} style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center', minWidth: 0, border: '1px solid var(--border-color-subtle)', borderRadius: 8, padding: 5, background: 'var(--subtle-bg)', color: 'var(--text-color)', cursor: 'pointer' }}>
                                              {renderSeriesPickerCover(series, 60, 84)}
                                              <span style={{ fontSize: 10, fontWeight: 600, width: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{series.title}</span>
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {mentionSuggestions[String(c.id ?? c._id)] && mentionSuggestions[String(c.id ?? c._id)].visible && (
                                      <div style={{ position: 'relative' }}>
                                        <div style={{ position: 'absolute', left: 12, top: 8, background: 'var(--subtle-bg)', border: '1px solid var(--border-color-subtle)', borderRadius: 8, zIndex: 60, minWidth: 200, boxShadow: '0 6px 18px rgba(0,0,0,0.06)' }}>
                                          {(mentionSuggestions[String(c.id ?? c._id)].items || []).map((it) => (
                                            <div key={it.value} onMouseDown={(e) => { e.preventDefault(); applyMentionSuggestion(it.value, String(c.id ?? c._id)) }} style={{ padding: '8px 10px', cursor: 'pointer' }}>
                                              <div style={{ fontWeight: 600 }}>{it.label}</div>
                                              <div style={{ fontSize: 12, color: 'var(--dimmed-text)' }}>@{it.value}</div>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 8, flexWrap: 'wrap' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                        <Button size="xs" variant="subtle" onClick={() => openReplySeriesPicker(c.id)} leftSection={<IconBook size={14} />}>Manhwa</Button>
                                      </div>
                                      <div style={{ display: 'flex', alignItems: 'center' }}>
                                        <Button
                                          size="xs"
                                          radius="xl"
                                          leftSection={<IconSend size={14} style={{ marginRight: -2 }} />}
                                          onClick={async () => { if (!user) { openLogin(); return } await handleSubmitReply(c.id) }}
                                          loading={replyBoxes[c.id]?.submitting}
                                          disabled={replyBoxes[c.id]?.submitting || contentLengthExcludingMentions(replyBoxes[c.id]?.text) < MIN_COMMENT_LENGTH}
                                        >
                                          {replyBoxes[c.id]?.submitting ? 'Enviando...' : (replyBoxes[c.id]?.success ? (<><IconCheck size={14} style={{ marginRight: 8 }} />Publicado</>) : 'Responder')}
                                        </Button>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </Group>
                    </div>
                  </Card>
                </div>
              ))
            })()}
          </Stack>

          {/* Paginación */}
          {!isShowcase && detailCommentsPagination && detailCommentsPagination.pages > 1 && (
            <Group position="center" mt="xl" pb="md">
              <CustomPagination
                value={detailCommentsPage}
                onChange={(p) => {
                  setDetailCommentsPage(p);
                  fetchTargetComments(p, detailCommentsPagination.limit || 20)
                }}
                total={detailCommentsPagination.pages}
                size="sm"
              />
            </Group>
          )}
        </div>
      )}

      {/* Modal para reportar comentario */}
      <Modal
        opened={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        centered
        radius="lg"
        size="md"
        overlayProps={{ blur: 5, opacity: 0.55 }}
        styles={{
          content: {
            border: '1px solid var(--border-color-subtle)',
            background: 'var(--card-bg-solid)',
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.28)',
            overflow: 'hidden',
          },
          header: { background: 'var(--card-bg-solid)', paddingBottom: 8 },
          body: { background: 'var(--card-bg-solid)', paddingTop: 4 },
          title: { fontWeight: 800, letterSpacing: '-0.01em' },
        }}
        title={
          <Group spacing={8}>
            <IconFlag size={18} stroke={1.8} style={{ color: 'rgb(var(--accent-cyan))' }} />
            <span>{lang === 'en' ? 'Report comment' : 'Reportar comentario'}</span>
          </Group>
        }
      >
        <div style={{ padding: '2px 2px 0' }}>
          <Text size="xs" fw={700} mb={8} style={{ color: 'var(--dimmed-text)', letterSpacing: '0.02em' }}>
            {lang === 'en' ? 'Reason' : 'Motivo'}
          </Text>
          <select
            value={reportReason}
            onChange={(e) => setReportReason(e.currentTarget.value)}
            style={{
              width: '100%',
              height: 44,
              padding: '0 12px',
              borderRadius: 10,
              border: '1px solid var(--border-color-subtle)',
              background: 'var(--card-bg-solid)',
              color: 'var(--text-color)'
            }}
          >
            <option value="spam">{lang === 'en' ? 'Spam' : 'Spam'}</option>
            <option value="harassment">{lang === 'en' ? 'Harassment' : 'Acoso'}</option>
            <option value="hate">{lang === 'en' ? 'Hate speech' : 'Contenido de odio'}</option>
            <option value="inappropriate">{lang === 'en' ? 'Inappropriate content' : 'Contenido inapropiado'}</option>
            <option value="other">{lang === 'en' ? 'Other' : 'Otro'}</option>
          </select>
          <Textarea
            mt="md"
            maxLength={500}
            value={reportDescription}
            onChange={(e) => setReportDescription(e.currentTarget.value)}
            placeholder={lang === 'en' ? 'Additional details (optional)' : 'Detalles adicionales (opcional)'}
            autosize
            minRows={4}
            styles={{
              input: {
                borderRadius: 10,
                border: '1px solid var(--border-color-subtle)',
                background: 'var(--page-bg)',
                color: 'var(--text-color)',
                lineHeight: 1.45,
                padding: '10px 12px',
              },
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 5 }}>
            <Text size="xs" style={{ color: 'var(--dimmed-text)' }}>
              {reportDescription.length}/500
            </Text>
          </div>
          {reportSent && (
            <Text size="sm" c="green" mt="sm" fw={600} role="status">
              {lang === 'en' ? 'Report submitted.' : 'Reporte enviado correctamente.'}
            </Text>
          )}
          {reportError && (
            <Text size="sm" c="red" mt="md" role="alert">{reportError}</Text>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-color-subtle)' }}>
            <Button variant="subtle" radius="md" onClick={() => setReportModalOpen(false)}>
              {reportSent ? (lang === 'en' ? 'Close' : 'Cerrar') : (lang === 'en' ? 'Cancel' : 'Cancelar')}
            </Button>
            {!reportSent && (
              <Button
                radius="md"
                loading={reportSubmitting}
                disabled={reportSubmitting}
                onClick={submitReport}
              >
                {lang === 'en' ? 'Send report' : 'Enviar reporte'}
              </Button>
            )}
          </div>
        </div>
      </Modal>

      {/* Modal para editar comentario */}
      <Modal
        opened={editModalOpen}
        onClose={() => { setEditModalOpen(false); setEditingComment(null) }}
        title={
          <Group spacing={8}>
            <IconEdit size={18} stroke={1.8} style={{ color: 'rgb(var(--accent-cyan))' }} />
            <span>Editar comentario</span>
          </Group>
        }
        centered
        radius="lg"
        size="md"
        overlayProps={{ blur: 5, opacity: 0.55 }}
        styles={{
          content: {
            border: '1px solid var(--border-color-subtle)',
            background: 'var(--card-bg-solid)',
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.28)',
            overflow: 'hidden',
          },
          header: { background: 'var(--card-bg-solid)', paddingBottom: 8 },
          body: { background: 'var(--card-bg-solid)', paddingTop: 4 },
          title: { fontWeight: 800, letterSpacing: '-0.01em' },
        }}
      >
        <div style={{ padding: '2px 2px 0' }}>
          <Textarea
            autosize
            minRows={5}
            value={editText}
            onChange={(e) => setEditText(e.currentTarget.value)}
            maxLength={MAX_COMMENT_LENGTH}
            placeholder="Escribe tu comentario..."
            styles={{
              input: {
                borderRadius: 10,
                border: '1px solid var(--border-color-subtle)',
                background: 'var(--page-bg)',
                color: 'var(--text-color)',
                lineHeight: 1.5,
                padding: '12px',
              },
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
            <Checkbox
              size="sm"
              label="Marcar como spoiler"
              checked={editIsSpoiler}
              onChange={(e) => setEditIsSpoiler(e.currentTarget.checked)}
            />
            <Text size="xs" style={{ color: 'var(--dimmed-text)' }}>
              {String(editText || '').length}/{MAX_COMMENT_LENGTH}
            </Text>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-color-subtle)' }}>
            <Button
              variant="subtle"
              radius="md"
              onClick={() => { setEditModalOpen(false); setEditingComment(null) }}
            >
              Cancelar
            </Button>
            <Button
              radius="md"
              onClick={handleSaveEdit}
              loading={editSubmitting}
              disabled={editSubmitting || (String(editText || '').trim().length < MIN_COMMENT_LENGTH)}
            >
              Guardar cambios
            </Button>
          </div>
        </div>
      </Modal>

      {/* Botón flotante de nuevo comentario */}
      {showNewCommentBtn && (
        <div style={{ position: 'fixed', left: '50%', bottom: 22, transform: 'translateX(-50%)', zIndex: 9999 }}>
          <Button
            radius="xl"
            onClick={() => {
              try {
                setShowNewCommentBtn(false)
                const c = commentsContainerRef.current
                if (c && typeof c.scrollTop === 'number') {
                  // Ir al final, donde están los mensajes más nuevos
                  c.scrollTo({ top: c.scrollHeight, behavior: 'smooth' })
                  // if we have a node for the incoming comment, ensure it's visible
                  const id = latestIncomingCommentRef.current
                  try {
                    const node = commentNodesRef.current && commentNodesRef.current[String(id)]
                    if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  } catch { /* noop */ }
                } else {
                  window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' })
                }
              } catch { /* noop */ }
            }}
            styles={{ root: { background: 'linear-gradient(135deg, rgb(var(--accent-cyan)) 0%, rgba(var(--accent-cyan), 0.9) 100%)', color: '#fff', boxShadow: '0 8px 24px rgba(6,182,212,0.12)' } }}
          >
            ↓ Nuevos mensajes
          </Button>
        </div>
      )}
    </div>
  )
}
