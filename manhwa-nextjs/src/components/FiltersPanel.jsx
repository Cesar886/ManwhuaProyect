'use client';

import { useState, useEffect, useRef } from 'react';
import { Modal, RangeSlider, Switch } from '@mantine/core';
import {
  IconAdjustmentsHorizontal, IconX, IconFilter,
  IconChevronDown, IconSortAscending, IconCircleDot,
  IconLayoutGrid, IconTag, IconCalendar,
  IconStar, IconBook, IconWorld, IconLanguage,
  IconSettings, IconClock, IconFlame, IconSparkles,
  IconTrendingUp, IconSortAZ, IconSortZA, IconClock2, IconMoodSmile,
} from '@tabler/icons-react';
import classes from './FiltersPanel.module.css';

/* ─── datos ─────────────────────────────────────────── */
const GENEROS = [
  'Acción','Aventura','Comedia','Drama','Fantasía','Romance',
  'Ciencia Ficción','Thriller','Horror','Misterio','Sobrenatural',
  'Deportes','Musical','Histórico','Psicológico','Mecha','Isekai',
  'Harem','Ecchi','Slice of Life','Josei','Seinen','Shounen','Shoujo',
];

const TAGS = [
  'Sistema','Regresión','Reencarnación','Overpowered','Murim','Gremio',
  'Mazmorras','Monstruos','Venganza','Magia','Espadas','Apocalipsis',
  'Villana','Contrato','Protagonista frío','Cultivación',
  'Nobleza','Torre','Academia','Vampiros','Demonios','Dioses',
];

const ESTADOS = [
  { label: 'Todos',       value: 'todos',        dot: '#9ca3af' },
  { label: 'En emisión',  value: 'en_emision',   dot: '#10b981' },
  { label: 'Completado',  value: 'completado',   dot: '#3b82f6' },
  { label: 'En pausa',    value: 'en_pausa',     dot: '#f59e0b' },
  { label: 'Cancelado',   value: 'cancelado',    dot: '#ef4444' },
  { label: 'Próximamente',value: 'proximo',      dot: '#8b5cf6' },
];

const TIPOS     = ['Manhwa','Manga','Manhua','Webtoon','Comic','Novela'];
const DEMOGRAFIAS = ['Shounen','Shoujo','Seinen','Josei','All Ages'];
const ORIGENES  = ['🇰🇷 Corea','🇯🇵 Japón','🇨🇳 China','🇭🇰 HK','🌐 Occidente','Otro'];
const IDIOMAS   = ['Español','Inglés','Portugués','Francés'];
const OPCIONES  = [
  'Solo con portada',
  'Solo completados',
  'Excluir hiatus',
  'Nuevos esta semana',
  'Traducción al español',
  'Populares (+1k vistas)',
  'Full color',
  'Formato vertical',
];

/* ─── subcomponente: sección acordeón ───────────────── */
function Section({ icon, title, count, expanded, onToggle, children }) {
  const ref = useRef(null);

  useEffect(() => {
    if (!expanded) return;
    const timer = setTimeout(() => {
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 180); // esperar a que termine la animación CSS
    return () => clearTimeout(timer);
  }, [expanded]);

  return (
    <div ref={ref} className={classes.section}>
      <button className={classes.sectionHeader} onClick={onToggle}>
        <div className={classes.sectionHeaderLeft}>
          <span className={classes.sectionIcon}>{icon}</span>
          <span className={classes.sectionTitle}>{title}</span>
          {count > 0 && <span className={classes.sectionCount}>{count}</span>}
        </div>
        <IconChevronDown
          size={13}
          className={`${classes.chevron} ${expanded ? classes.chevronOpen : ''}`}
        />
      </button>
      {expanded && <div className={classes.sectionBody}>{children}</div>}
    </div>
  );
}

/* ─── componente principal ───────────────────────────── */
export default function FiltersPanel({ onApply, onClear } = {}) {
  const [opened, setOpened]   = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  /* filter state */
  const [orden,         setOrden]         = useState('Según la pestaña');
  const [estado,        setEstado]        = useState('todos');
  const [tipos,         setTipos]         = useState([]);
  const [demografias,   setDemografias]   = useState([]);
  const [generos,       setGeneros]       = useState([]);
  const [tags,          setTags]          = useState([]);
  const [anios,         setAnios]         = useState([2000, new Date().getFullYear()]);
  const [score,         setScore]         = useState([0, 10]);
  const [caps,          setCaps]          = useState([1, 500]);
  const [origen,        setOrigen]        = useState([]);
  const [idioma,        setIdioma]        = useState([]);
  const [opciones,      setOpciones]      = useState([]);
  const [actualizacion, setActualizacion] = useState('cualquier_fecha');

  /* accordion open state */
  const [open, setOpen] = useState({
    orden: true, generos: true, tipo: false,
    tags: false, estado: false, rangos: false,
    avanzado: false, actualizacion: false,
  });
  const toggle = k => setOpen(s => ({ ...s, [k]: !s[k] }));

  const toggleArr = (arr, set, val) =>
    set(p => p.includes(val) ? p.filter(x => x !== val) : [...p, val]);

  /* active filter count */
  const counts = {
    orden:        orden !== 'Según la pestaña' ? 1 : 0,
    estado:       estado !== 'todos' ? 1 : 0,
    tipo:         tipos.length + demografias.length,
    generos:      generos.length,
    tags:         tags.length,
    rangos:       (anios[0]!==2000||anios[1]!==new Date().getFullYear()?1:0) + (score[0]!==0||score[1]!==10?1:0) + (caps[0]!==1||caps[1]!==500?1:0),
    avanzado:     origen.length + idioma.length + opciones.length,
    actualizacion:actualizacion !== 'cualquier_fecha' ? 1 : 0,
  };
  const totalActive = Object.values(counts).reduce((a,b) => a+b, 0);

  /* active filter chips for the strip */
  const activeChips = [
    ...(orden !== 'Según la pestaña' ? [{ label: orden, clear: () => setOrden('Según la pestaña') }] : []),
    ...(estado !== 'todos' ? [{ label: ESTADOS.find(e=>e.value===estado)?.label, clear: () => setEstado('todos') }] : []),
    ...tipos.map(t    => ({ label: t, clear: () => toggleArr(tipos, setTipos, t) })),
    ...demografias.map(d => ({ label: d, clear: () => toggleArr(demografias, setDemografias, d) })),
    ...generos.map(g  => ({ label: g, clear: () => toggleArr(generos, setGeneros, g) })),
    ...tags.map(t     => ({ label: t, clear: () => toggleArr(tags, setTags, t) })),
    ...origen.map(o   => ({ label: o, clear: () => toggleArr(origen, setOrigen, o) })),
    ...idioma.map(i   => ({ label: i, clear: () => toggleArr(idioma, setIdioma, i) })),
    ...opciones.map(o => ({ label: o, clear: () => toggleArr(opciones, setOpciones, o) })),
  ];

  const handleClear = () => {
    setOrden('Según la pestaña'); setEstado('todos');
    setTipos([]); setDemografias([]); setGeneros([]); setTags([]);
    setAnios([2000,new Date().getFullYear()]); setScore([0,10]); setCaps([1,500]);
    setOrigen([]); setIdioma([]); setOpciones([]);
    setActualizacion('cualquier_fecha');
  };

  const sliderBase = {
    track: { background: 'rgba(255,255,255,0.07)' },
    bar:   { background: 'linear-gradient(90deg, rgb(99,102,241), rgb(34,211,238))' },
    thumb: { borderColor: 'rgb(34,211,238)', background: '#0F0F14', boxShadow: '0 0 0 2px rgba(34,211,238,0.35)', width: 14, height: 14 },
    markLabel: { fontSize: '0.65rem', color: 'var(--text-muted,#9ca3af)', marginTop: 4 },
  };

  /* SSR: botón plano hasta que el modal esté disponible en el cliente */
  if (!mounted) {
    return (
      <button className={classes.filterBtn} aria-label="Abrir filtros">
        <IconAdjustmentsHorizontal size={16} stroke={2} className={classes.filterBtnIcon} />
        <span className={classes.filterBtnText}>Filtros</span>
      </button>
    );
  }

  return (
    <>
      <button
        suppressHydrationWarning
        onClick={() => setOpened(true)}
        className={classes.filterBtn}
        aria-label="Abrir filtros"
        aria-haspopup="dialog"
        aria-expanded={opened}
      >
        <IconAdjustmentsHorizontal size={16} stroke={2} className={classes.filterBtnIcon} />
        <span className={classes.filterBtnText}>Filtros</span>
      </button>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        centered
        size={380}
        title="Filtros de búsqueda"
        withCloseButton={false}
        padding={0}
        radius="lg"
        keepMounted
        overlayProps={{ backgroundOpacity: 0.55, blur: 3 }}
        styles={{
          content: { background: 'var(--modal-bg, #171a24)', border: '1px solid var(--border-subtle, #323746)', overflow: 'hidden', width: 'min(380px, calc(100vw - 48px))', maxHeight: 'calc(100dvh - 80px)' },
          body: { padding: 0 },
          header: { display: 'none' },
        }}
      >
        <div className={classes.panel}>

          {/* Header */}
          <div className={classes.panelHeader}>
            <div className={classes.panelHeaderLeft}>
              <div className={classes.panelHeaderIcon}>
                <IconFilter size={14} stroke={2.2} />
              </div>
              <span className={classes.panelTitle}>Filtros de búsqueda</span>
            </div>
            <div className={classes.panelHeaderRight}>
              {totalActive > 0 && (
                <span className={classes.activeBadge}>{totalActive} activos</span>
              )}
              <button className={classes.panelClose} onClick={() => setOpened(false)} aria-label="Cerrar">
                <IconX size={13} />
              </button>
            </div>
          </div>

          {/* Active filter chips strip */}
          {activeChips.length > 0 && (
            <div className={classes.activeStrip}>
              {activeChips.map((c, i) => (
                <button key={i} className={classes.activeChip} onClick={c.clear}>
                  {c.label}
                  <span className={classes.activeChipX}><IconX size={10} /></span>
                </button>
              ))}
            </div>
          )}

          {/* Scrollable sections */}
          <div className={classes.scrollBody}>

            {/* Ordenar */}
            <Section icon={<IconSortAscending size={13}/>} title="Ordenar por" count={counts.orden} expanded={open.orden} onToggle={()=>toggle('orden')}>
              <div className={classes.ordenGrid}>
                {[
                  { value: 'Según la pestaña', icon: <IconLayoutGrid size={14}/> },
                  { value: 'Más populares', icon: <IconFlame size={14}/>      },
                  { value: 'Más recientes', icon: <IconSparkles size={14}/>   },
                  { value: 'Más valorados', icon: <IconStar size={14}/>       },
                  { value: 'Más capítulos', icon: <IconBook size={14}/>       },
                  { value: 'Actualizados',  icon: <IconTrendingUp size={14}/> },
                  { value: 'A-Z',           icon: <IconSortAZ size={14}/>     },
                  { value: 'Z-A',           icon: <IconSortZA size={14}/>     },
                ].map(o => {
                  const active = orden === o.value;
                  return (
                    <button
                      key={o.value}
                      className={`${classes.ordenBtn} ${active ? classes.ordenBtnActive : ''}`}
                      onClick={() => setOrden(o.value)}
                    >
                      <span className={`${classes.ordenBtnIcon} ${active ? classes.ordenBtnIconActive : ''}`}>
                        {o.icon}
                      </span>
                      <span className={classes.ordenBtnLabel}>{o.value}</span>
                    </button>
                  );
                })}
              </div>
            </Section>

            {/* Géneros */}
            <Section icon={<IconTag size={13}/>} title="Géneros" count={counts.generos} expanded={open.generos} onToggle={()=>toggle('generos')}>
              <div className={classes.pillGroup}>
                {GENEROS.map(g => (
                  <button key={g} onClick={() => toggleArr(generos, setGeneros, g)}
                    className={`${classes.pill} ${generos.includes(g) ? classes.pillActive : ''}`}>
                    {g}
                  </button>
                ))}
              </div>
            </Section>

            {/* Tipo / Demografía */}
            <Section icon={<IconLayoutGrid size={13}/>} title="Tipo / Demografía" count={counts.tipo} expanded={open.tipo} onToggle={()=>toggle('tipo')}>
              <div style={{ marginBottom: '0.5rem' }}>
                <div style={{ fontSize: '0.68rem', color: 'var(--text-muted,#9ca3af)', marginBottom: '0.35rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Formato</div>
                <div className={classes.pillGroup}>
                  {TIPOS.map(t => (
                    <button key={t} onClick={() => toggleArr(tipos, setTipos, t)}
                      className={`${classes.pill} ${tipos.includes(t) ? classes.pillActive : ''}`}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.68rem', color: 'var(--text-muted,#9ca3af)', marginBottom: '0.35rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Demografía</div>
                <div className={classes.pillGroup}>
                  {DEMOGRAFIAS.map(d => (
                    <button key={d} onClick={() => toggleArr(demografias, setDemografias, d)}
                      className={`${classes.pill} ${demografias.includes(d) ? classes.pillActive : ''}`}>
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            </Section>

            {/* Tags */}
            <Section icon={<IconTag size={13}/>} title="Tags especiales" count={counts.tags} expanded={open.tags} onToggle={()=>toggle('tags')}>
              <div className={classes.pillGroup}>
                {TAGS.map(t => (
                  <button key={t} onClick={() => toggleArr(tags, setTags, t)}
                    className={`${classes.pill} ${tags.includes(t) ? classes.pillPurpleActive : ''}`}>
                    {t}
                  </button>
                ))}
              </div>
            </Section>

            {/* Estado */}
            <Section icon={<IconCircleDot size={13}/>} title="Estado" count={counts.estado} expanded={open.estado} onToggle={()=>toggle('estado')}>
              <div className={classes.statusGrid}>
                {ESTADOS.map(e => (
                  <button
                    key={e.value}
                    className={classes.statusPill}
                    onClick={() => setEstado(e.value)}
                    style={estado === e.value ? {
                      background: `${e.dot}18`,
                      borderColor: `${e.dot}55`,
                      color: e.dot,
                      fontWeight: 600,
                    } : {}}
                  >
                    <span className={classes.statusDot} style={{ background: e.dot }} />
                    {e.label}
                  </button>
                ))}
              </div>
            </Section>

            {/* Rangos */}
            <Section icon={<IconStar size={13}/>} title="Rangos" count={counts.rangos} expanded={open.rangos} onToggle={()=>toggle('rangos')}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>

                {/* ── Año ── */}
                <div className={classes.rangeCard}>
                  <div className={classes.rangeCardTop}>
                    <div className={classes.rangeCardLeft}>
                      <div className={classes.rangeCardIcon}><IconCalendar size={13}/></div>
                      <span className={classes.rangeCardLabel}>Año de publicación</span>
                    </div>
                    <div className={classes.rangeCardRight}>
                      <span className={classes.rangeValueDisplay}>{anios[0]} – {anios[1]}</span>
                      {(anios[0] !== 2000 || anios[1] !== new Date().getFullYear()) && (
                        <button className={classes.rangeResetBtn} onClick={() => setAnios([2000, new Date().getFullYear()])} aria-label="Resetear año">
                          <IconX size={10}/>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className={classes.rangePresets}>
                    {[
                      { label: 'Clásico',    range: [2000, 2010] },
                      { label: 'Consagrado', range: [2010, 2017] },
                      { label: 'Moderno',    range: [2017, 2022] },
                      { label: 'Reciente',   range: [2022, new Date().getFullYear()] },
                    ].map(p => {
                      const active = anios[0] === p.range[0] && anios[1] === p.range[1];
                      return (
                        <button key={p.label}
                          className={`${classes.rangePreset} ${active ? classes.rangePresetActive : ''}`}
                          onClick={() => setAnios(p.range)}>
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className={classes.rangeSliderWrap}>
                    <RangeSlider min={2000} max={new Date().getFullYear()} step={1} value={anios} onChange={setAnios}
                      color="cyan" minRange={1}
                      marks={[{value:2000,label:'2000'},{value:2012,label:'2012'},{value:new Date().getFullYear(),label:String(new Date().getFullYear())}]}
                      styles={sliderBase}/>
                  </div>
                </div>

                {/* ── Puntuación ── */}
                <div className={classes.rangeCard}>
                  <div className={classes.rangeCardTop}>
                    <div className={classes.rangeCardLeft}>
                      <div className={classes.rangeCardIcon} style={{ background: 'rgba(234,179,8,0.1)', color: 'rgb(234,179,8)' }}>
                        <IconStar size={13}/>
                      </div>
                      <span className={classes.rangeCardLabel}>Puntuación</span>
                    </div>
                    <div className={classes.rangeCardRight}>
                      <span className={`${classes.rangeValueDisplay} ${classes.rangeValueDisplayGold}`}>
                        ★ {score[0].toFixed(1)} – {score[1].toFixed(1)}
                      </span>
                      {(score[0] !== 0 || score[1] !== 10) && (
                        <button className={classes.rangeResetBtn} onClick={() => setScore([0, 10])} aria-label="Resetear puntuación">
                          <IconX size={10}/>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className={classes.rangePresets}>
                    {[
                      { label: '★ Decente 6+',      range: [6,   10] },
                      { label: '★ Buena 7.5+',      range: [7.5, 10] },
                      { label: '★ Muy buena 8.5+',  range: [8.5, 10] },
                      { label: '★ Obra maestra 9+', range: [9,   10] },
                    ].map(p => {
                      const active = score[0] === p.range[0] && score[1] === p.range[1];
                      return (
                        <button key={p.label}
                          className={`${classes.rangePreset} ${active ? classes.rangePresetActiveGold : ''}`}
                          onClick={() => setScore(p.range)}>
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className={classes.rangeSliderWrap}>
                    <RangeSlider min={0} max={10} step={0.5} value={score} onChange={setScore}
                      color="yellow"
                      marks={[{value:0,label:'0'},{value:5,label:'5'},{value:10,label:'10'}]}
                      styles={{ ...sliderBase,
                        bar:   { background: 'linear-gradient(90deg, rgb(234,179,8), rgb(251,146,60))' },
                        thumb: { borderColor:'rgb(234,179,8)', background:'#0F0F14', boxShadow:'0 0 0 2px rgba(234,179,8,0.35)', width:14, height:14 },
                      }}/>
                  </div>
                </div>

                {/* ── Capítulos ── */}
                <div className={classes.rangeCard}>
                  <div className={classes.rangeCardTop}>
                    <div className={classes.rangeCardLeft}>
                      <div className={classes.rangeCardIcon}><IconBook size={13}/></div>
                      <span className={classes.rangeCardLabel}>Número de capítulos</span>
                    </div>
                    <div className={classes.rangeCardRight}>
                      <span className={classes.rangeValueDisplay}>
                        {caps[0]} – {caps[1] >= 500 ? '500+' : caps[1]}
                      </span>
                      {(caps[0] !== 1 || caps[1] !== 500) && (
                        <button className={classes.rangeResetBtn} onClick={() => setCaps([1, 500])} aria-label="Resetear capítulos">
                          <IconX size={10}/>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className={classes.rangePresets}>
                    {[
                      { label: 'Corto  <50',    range: [1,   50]  },
                      { label: 'Medio  50-200', range: [50,  200] },
                      { label: 'Largo  200-500',range: [200, 500] },
                      { label: 'Épico  100+',   range: [100, 500] },
                    ].map(p => {
                      const active = caps[0] === p.range[0] && caps[1] === p.range[1];
                      return (
                        <button key={p.label}
                          className={`${classes.rangePreset} ${active ? classes.rangePresetActive : ''}`}
                          onClick={() => setCaps(p.range)}>
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className={classes.rangeSliderWrap}>
                    <RangeSlider min={1} max={500} step={5} value={caps} onChange={setCaps}
                      color="cyan"
                      marks={[{value:1,label:'1'},{value:100,label:'100'},{value:250,label:'250'},{value:500,label:'500+'}]}
                      styles={sliderBase}/>
                  </div>
                </div>

              </div>
            </Section>

            {/* Avanzado */}
            <Section icon={<IconSettings size={13}/>} title="Avanzado" count={counts.avanzado} expanded={open.avanzado} onToggle={()=>toggle('avanzado')}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>

                <div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted,#9ca3af)', marginBottom: '0.35rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                    <IconWorld size={10} style={{display:'inline',marginRight:4}}/>País de origen
                  </div>
                  <div className={classes.pillGroup}>
                    {ORIGENES.map(o => (
                      <button key={o} onClick={() => toggleArr(origen, setOrigen, o)}
                        className={`${classes.pill} ${origen.includes(o) ? classes.pillActive : ''}`}>
                        {o}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted,#9ca3af)', marginBottom: '0.35rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                    <IconLanguage size={10} style={{display:'inline',marginRight:4}}/>Idioma
                  </div>
                  <div className={classes.pillGroup}>
                    {IDIOMAS.map(l => (
                      <button key={l} onClick={() => toggleArr(idioma, setIdioma, l)}
                        className={`${classes.pill} ${idioma.includes(l) ? classes.pillActive : ''}`}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted,#9ca3af)', marginBottom: '0.35rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                    Opciones
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {OPCIONES.map(opt => (
                      <div key={opt} className={classes.switchRow}>
                        <label className={classes.switchLabel} htmlFor={`opt-${opt}`}>{opt}</label>
                        <Switch
                          id={`opt-${opt}`}
                          checked={opciones.includes(opt)}
                          onChange={() => toggleArr(opciones, setOpciones, opt)}
                          color="cyan"
                          size="xs"
                        />
                      </div>
                    ))}
                  </div>
                </div>

              </div>
            </Section>

            {/* Actualización */}
            <Section icon={<IconClock size={13}/>} title="Última actualización" count={counts.actualizacion} expanded={open.actualizacion} onToggle={()=>toggle('actualizacion')}>
              <div className={classes.pillGroup}>
                {[
                  { label: 'Cualquier fecha', value: 'cualquier_fecha' },
                  { label: 'Hoy',             value: 'hoy' },
                  { label: 'Esta semana',     value: 'esta_semana' },
                  { label: 'Este mes',        value: 'este_mes' },
                  { label: 'Últimos 3 meses', value: 'ultimos_3' },
                  { label: 'Este año',        value: 'este_anio' },
                ].map(({ label, value }) => (
                  <button key={value} onClick={() => setActualizacion(value)}
                    className={`${classes.pill} ${actualizacion === value ? classes.pillActive : ''}`}>
                    {label}
                  </button>
                ))}
              </div>
            </Section>

          </div>

          {/* Footer */}
          <div className={classes.panelFooter}>
            <button className={classes.applyBtn} onClick={() => {
              setOpened(false);
              if (onApply) {
                onApply({ orden, estado, tipos, demografias, generos, tags, anios, score, caps, origen, idioma, opciones, actualizacion });
              }
            }}>
              Aplicar filtros
            </button>
            <button className={classes.clearBtn} onClick={() => { handleClear(); onClear?.(); }}>
              Limpiar todo
            </button>
          </div>

        </div>
      </Modal>
    </>
  );
}
