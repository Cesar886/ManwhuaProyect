"use client";

import React, { createContext, useContext, useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { login as apiLogin, googleLogin as apiGoogleLogin, discordLogin as apiDiscordLogin, getCurrentUser as apiGetCurrentUser, refreshSession as apiRefreshSession, logout as apiLogout, updateUserProfile as apiUpdateUserProfile, updateUserAvatar as apiUpdateUserAvatar, invalidateUserCache } from '../api/client'
import { getOfflineIdentity, setOfflineUser } from '@/lib/offlineDownloads'
import { readSessionSnapshot, toSessionSnapshot, writeSessionSnapshot } from '@/lib/sessionSnapshot.mjs'

const AuthContext = createContext(null)

/** Extract user object from various API response shapes */
function extractUser(res) {
  if (!res || typeof res !== 'object') return null
  if (res.data?.user) return res.data.user
  if (res.user) return res.user
  if (res.name && res.email) return res
  return null
}

export function useAuth() {
  return useContext(AuthContext)
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [authStatus, setAuthStatus] = useState('loading')
  const [sessionPreview, setSessionPreview] = useState(null)
  const [showLogin, setShowLogin] = useState(false)

  const openLogin = useCallback(() => setShowLogin(true), [])
  const closeLogin = useCallback(() => setShowLogin(false), [])

  // Prevent multiple simultaneous /api/auth/me requests
  const fetchUserPromiseRef = useRef(null)
  const hasFetchedRef = useRef(false)
  const userRef = useRef(null)

  // Read only the small visual snapshot before the first browser paint. It is
  // never used to grant access; /auth/me still resolves the real session.
  useLayoutEffect(() => {
    setSessionPreview(readSessionSnapshot())
  }, [])

  const commitUser = useCallback((nextUser) => {
    setUser(nextUser)
    userRef.current = nextUser
    if (nextUser) {
      const snapshot = readSessionSnapshot()
      const nextSnapshot = { ...snapshot, ...toSessionSnapshot(nextUser) }
      setSessionPreview(nextSnapshot)
      writeSessionSnapshot(nextUser)
    } else {
      setSessionPreview(null)
      writeSessionSnapshot(null)
    }
  }, [])

  const refreshUser = useCallback(async (force = false) => {
    if (!force && hasFetchedRef.current) {
      return Promise.resolve(userRef.current)
    }

    if (!force && fetchUserPromiseRef.current) return fetchUserPromiseRef.current

    fetchUserPromiseRef.current = (async () => {
      try {
        if (!hasFetchedRef.current) setLoading(true)
        const res = await apiGetCurrentUser()
        const u = extractUser(res)
        commitUser(u)
        if (u) {
          await setOfflineUser(u).catch(() => {})
          setAuthStatus('authenticated')
        } else {
          setAuthStatus('guest')
        }
        hasFetchedRef.current = true
        return u
      } catch (e) {
        if (e?.status === 401) {
          try {
            await apiRefreshSession()
            invalidateUserCache()
            const refreshed = extractUser(await apiGetCurrentUser())
            if (refreshed) {
              commitUser(refreshed)
              await setOfflineUser(refreshed).catch(() => {})
              setAuthStatus('authenticated')
              hasFetchedRef.current = true
              return refreshed
            }
          } catch { /* Refresh cookie absent or expired. */ }
        }
        const isTransient = !e?.status || e.status === 408 || e.status === 429 || e.status >= 500
        const offlineIdentity = isTransient ? await getOfflineIdentity().catch(() => null) : null
        if (offlineIdentity && (typeof navigator === 'undefined' || !navigator.onLine || isTransient)) {
          commitUser(offlineIdentity)
          setAuthStatus('offline')
        } else if (e?.status === 401) {
          // The server confirmed the session is invalid. Keep downloads in
          // their per-user cache, but do not expose them as an active session.
          commitUser(null)
          await setOfflineUser(null).catch(() => {})
          setAuthStatus('guest')
        } else if (userRef.current) {
          // A 403 or a transient server failure is not a logout.
          setUser(userRef.current)
          setAuthStatus('authenticated')
        } else {
          setAuthStatus('guest')
        }
        hasFetchedRef.current = true
        if (e && !isTransient && e.status !== 401 && e.status !== 403) {
          console.error('Error al obtener usuario actual:', e)
        }
        return null
      } finally {
        setLoading(false)
        fetchUserPromiseRef.current = null
      }
    })()

    return fetchUserPromiseRef.current
  }, [commitUser])

  useEffect(() => {
    refreshUser()
  }, [refreshUser])

  const doLogin = async (credentials) => {
    invalidateUserCache()
    const payload = {
      login: credentials.login || credentials.email || credentials.username || '',
      password: credentials.password,
      remember: credentials.remember || false,
    }
    const res = await apiLogin(payload)
    const u = extractUser(res)
    if (u) commitUser(u)
    invalidateUserCache()
    await refreshUser(true)
    closeLogin()
    return res
  }

  const doGoogleLogin = async (token, tokenType = 'credential') => {
    invalidateUserCache()
    if (!token) throw new Error('Token de Google requerido')
    const res = await apiGoogleLogin(token, tokenType)
    if (!res || (!res.success && !res.data && !res.user)) {
      throw new Error(res?.message || 'Respuesta inválida del servidor')
    }
    const u = extractUser(res)
    if (u) commitUser(u)
    invalidateUserCache()
    await refreshUser(true)
    closeLogin()
    return res
  }

  const doDiscordLogin = async (code) => {
    invalidateUserCache()
    const res = await apiDiscordLogin(code)
    const u = extractUser(res)
    if (u) commitUser(u)
    invalidateUserCache()
    await refreshUser(true)
    closeLogin()
    return res
  }

  // Update user profile and local state immediately
  const updateProfile = async (targetUserId, data) => {
    try {
      const currentUserId = user?.id || user?._id
      if (!currentUserId || String(targetUserId) !== String(currentUserId)) {
        const error = new Error('No tienes permiso para modificar este perfil')
        error.status = 403
        throw error
      }

      const payload = {
        ...(data.display_name !== undefined ? { displayName: data.display_name } : {}),
        ...(data.bio !== undefined ? { bio: data.bio } : {}),
        ...(data.location !== undefined ? { location: data.location } : {}),
        ...(data.show_active_reader !== undefined ? { showActiveReader: data.show_active_reader } : {}),
        ...(data.social_links !== undefined ? { socialLinks: data.social_links } : {}),
        ...(data.favorite_characters !== undefined ? { favoriteCharacters: data.favorite_characters } : {}),
        ...(data.profile_background !== undefined ? { profileBackground: data.profile_background } : {}),
        ...(data.profile_texture !== undefined ? { profileTexture: data.profile_texture } : {}),
        ...(data.profile_text_color !== undefined ? { profileTextColor: data.profile_text_color } : {}),
        ...(data.profile_color_mode !== undefined ? { profileColorMode: data.profile_color_mode } : {}),
        ...(data.profile_color1 !== undefined ? { profileColor1: data.profile_color1 } : {}),
        ...(data.profile_color2 !== undefined ? { profileColor2: data.profile_color2 } : {}),
      }
      // Keep every consumer in sync while the partial update is in flight.
      const optimisticUser = {
        ...(userRef.current || user || {}),
        ...data,
        display_name: data.display_name ?? userRef.current?.display_name ?? user?.display_name,
        displayName: data.display_name ?? userRef.current?.displayName ?? user?.displayName,
        show_active_reader: data.show_active_reader ?? userRef.current?.show_active_reader ?? user?.show_active_reader,
        showActiveReader: data.show_active_reader ?? userRef.current?.showActiveReader ?? user?.showActiveReader,
        social_links: data.social_links ?? userRef.current?.social_links ?? user?.social_links,
        socialLinks: data.social_links ?? userRef.current?.socialLinks ?? user?.socialLinks,
        favorite_characters: data.favorite_characters ?? userRef.current?.favorite_characters ?? user?.favorite_characters,
        favoriteCharacters: data.favorite_characters ?? userRef.current?.favoriteCharacters ?? user?.favoriteCharacters,
      }
      userRef.current = optimisticUser
      setUser(optimisticUser)
      const res = await apiUpdateUserProfile(payload)
      invalidateUserCache()
      const updatedUser = res?.data?.user || res?.user || {}
      const previousUser = userRef.current || user || {}
      const nextUser = {
        ...previousUser,
        ...data,
        ...updatedUser,
        display_name: updatedUser.displayName ?? updatedUser.display_name ?? data.display_name ?? previousUser.display_name,
        bio: updatedUser.bio ?? data.bio ?? previousUser.bio,
        location: updatedUser.location ?? data.location ?? previousUser.location,
        show_active_reader: updatedUser.showActiveReader ?? updatedUser.show_active_reader ?? data.show_active_reader ?? previousUser.show_active_reader,
        social_links: updatedUser.socialLinks ?? updatedUser.social_links ?? data.social_links ?? previousUser.social_links,
        favoriteCharacters: updatedUser.favoriteCharacters ?? updatedUser.favorite_characters ?? data.favorite_characters ?? previousUser.favoriteCharacters ?? previousUser.favorite_characters ?? [],
        favorite_characters: updatedUser.favoriteCharacters ?? updatedUser.favorite_characters ?? data.favorite_characters ?? previousUser.favoriteCharacters ?? previousUser.favorite_characters ?? [],
        profileTextColor: updatedUser.profileTextColor ?? updatedUser.profile_text_color ?? data.profileTextColor ?? data.profile_text_color ?? previousUser.profileTextColor ?? previousUser.profile_text_color,
        profile_text_color: updatedUser.profileTextColor ?? updatedUser.profile_text_color ?? data.profile_text_color ?? data.profileTextColor ?? previousUser.profile_text_color ?? previousUser.profileTextColor,
        profileColorMode: updatedUser.profileColorMode ?? updatedUser.profile_color_mode ?? data.profile_color_mode ?? previousUser.profileColorMode ?? previousUser.profile_color_mode,
        profile_color_mode: updatedUser.profileColorMode ?? updatedUser.profile_color_mode ?? data.profile_color_mode ?? previousUser.profile_color_mode ?? previousUser.profileColorMode,
        profileColor1: updatedUser.profileColor1 ?? updatedUser.profile_color1 ?? data.profile_color1 ?? previousUser.profileColor1 ?? previousUser.profile_color1,
        profile_color1: updatedUser.profileColor1 ?? updatedUser.profile_color1 ?? data.profile_color1 ?? previousUser.profile_color1 ?? previousUser.profileColor1,
        profileColor2: updatedUser.profileColor2 ?? updatedUser.profile_color2 ?? data.profile_color2 ?? previousUser.profileColor2 ?? previousUser.profile_color2,
        profile_color2: updatedUser.profileColor2 ?? updatedUser.profile_color2 ?? data.profile_color2 ?? previousUser.profile_color2 ?? previousUser.profileColor2,
      }
      userRef.current = nextUser
      setUser(nextUser)
      setSessionPreview(toSessionSnapshot(nextUser))
      writeSessionSnapshot(nextUser)

      return res;
    } catch (e) {
      console.error('Error updating profile:', e, e?.body?.errors || '');
      throw e;
    }
  }

  const updateAvatar = async (avatarUrl) => {
    try {
      const res = await apiUpdateUserAvatar(avatarUrl)
      const currentUser = userRef.current || user || {}
      const nextUser = { ...currentUser, avatar_url: avatarUrl, avatarUrl }
      userRef.current = nextUser
      setUser(nextUser)
      setSessionPreview(toSessionSnapshot(nextUser))
      writeSessionSnapshot(nextUser)
      return res
    } catch (e) {
      console.error('Error updating profile avatar:', e)
      throw e
    }
  }

  const updateFollowingCount = (followingCount) => {
    const currentUser = userRef.current || user
    if (!currentUser) return
    const nextUser = {
      ...currentUser,
      following_count: followingCount,
      followingCount,
    }
    userRef.current = nextUser
    setUser(nextUser)
  }

  const doLogout = async () => {
    try { await apiLogout() } catch { /* continue cleaning client state */ }
    try {
      document.cookie = 'token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT;'
      document.cookie = 'refreshToken=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT;'
    } catch { /* non-httpOnly cookies only */ }
      commitUser(null)
    await setOfflineUser(null).catch(() => {})
    hasFetchedRef.current = false
  }

  const value = {
    user,
    sessionPreview,
    refreshUser,
    loading,
    authStatus,
    showLogin,
    openLogin,
    closeLogin,
    doLogin,
    doGoogleLogin,
    doDiscordLogin,
    doLogout,
    updateProfile,
    updateAvatar,
    updateFollowingCount,
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

export default AuthContext
