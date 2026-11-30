'use client'
import RouteError from '@/components/RouteError'
export default function ColeccionesError({ error }) {
  return <RouteError error={error} reset={() => window.location.reload()} title="Error cargando colecciones" />
}
