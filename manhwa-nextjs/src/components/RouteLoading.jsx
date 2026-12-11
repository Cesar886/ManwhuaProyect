import Header from '@/components/Header'
import LoadingSpinner from '@/components/LoadingSpinner'

export default function RouteLoading() {
  return (
    <>
      <Header />
      <main
        aria-busy="true"
        style={{
          minHeight: '100vh',
          paddingTop: 'var(--header-height, 80px)',
          display: 'grid',
          placeItems: 'center',
          background: 'var(--page-bg)',
        }}
      >
        <LoadingSpinner size="xl" />
      </main>
    </>
  )
}
