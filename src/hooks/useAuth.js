import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { IS_NATIVE } from '../lib/capacitor'
import { logEvent } from '../lib/firebase'

// ── 모듈 레벨 싱글톤 ─────────────────────────────────────────
// useAuth() 가 여러 컴포넌트에서 호출되어도 딥링크 리스너는 1번만 등록
let _deepLinkInitialized = false
const _processedUrls = new Set()

async function _initDeepLinkOnce() {
  if (_deepLinkInitialized) return
  _deepLinkInitialized = true
  if (!IS_NATIVE) return

  const handleDeepLink = async (url) => {
    if (!url || !url.includes('login-callback')) return
    if (_processedUrls.has(url)) return
    _processedUrls.add(url)

    // Custom Tab 자동 닫기
    try {
      const { Browser } = await import('@capacitor/browser')
      await Browser.close()
    } catch (_) {}

    try {
      // URL 파싱 — 커스텀 스킴은 new URL()이 일부 OS에서 실패할 수 있으므로 수동 파싱 백업
      let searchPart = ''
      let hashPart = ''
      try {
        const u = new URL(url)
        searchPart = u.search.startsWith('?') ? u.search.slice(1) : u.search
        hashPart   = u.hash.startsWith('#') ? u.hash.slice(1) : u.hash
      } catch {
        const qIdx = url.indexOf('?')
        const hIdx = url.indexOf('#')
        if (qIdx >= 0) searchPart = url.slice(qIdx + 1, hIdx >= 0 ? hIdx : undefined)
        if (hIdx >= 0) hashPart   = url.slice(hIdx + 1)
      }

      const search = new URLSearchParams(searchPart)
      const hash   = new URLSearchParams(hashPart)

      // OAuth provider 에러 우선 검사
      const errParam = search.get('error') || search.get('error_description') || hash.get('error') || hash.get('error_description')
      if (errParam) {
        console.error('[OAuth] 카카오 로그인 실패:', errParam)
        return
      }

      // implicit flow: access_token 우선
      const accessToken  = hash.get('access_token')  || search.get('access_token')
      const refreshToken = hash.get('refresh_token') || search.get('refresh_token')
      if (accessToken && refreshToken) {
        const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
        if (error) console.error('[OAuth] 세션 설정 실패:', error.message)
        return
      }

      // PKCE 백업 (혹시 code 가 올 경우)
      const code = search.get('code') || hash.get('code')
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code)
        if (error) console.error('[OAuth] 세션 교환 실패:', error.message)
        return
      }

      console.error('[OAuth] 딥링크에 인증 정보 없음', { searchPart, hashPart })
    } catch (e) {
      console.error('[OAuth] 처리 오류:', e)
    }
  }

  try {
    const { App } = await import('@capacitor/app')
    // 1) 런타임 딥링크
    App.addListener('appUrlOpen', ({ url }) => handleDeepLink(url))
    // 2) 콜드 스타트 딥링크
    const result = await App.getLaunchUrl()
    if (result?.url) handleDeepLink(result.url)
  } catch (e) {
    console.error('[OAuth] @capacitor/app 로드 실패:', e)
  }
}

export function useAuth() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // 모듈 레벨 싱글톤이라 몇 번 호출해도 안전
    _initDeepLinkOnce()

    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null)
      setLoading(false)
    })

    // 로그인 성공을 가장 정확히 잡을 수 있는 유일한 지점 (이메일·카카오 OAuth 둘 다 여기로 모인다).
    // 앱 시작 시 복원되는 세션은 INITIAL_SESSION 으로 분리돼 오므로 SIGNED_IN 만 보면 신규 로그인이다.
    // 다만 앱 복귀 시 SIGNED_IN 이 재발생할 수 있어, 이미 알고 있는 사용자면 세지 않는다.
    let knownUserId = null
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const nextId = session?.user?.id ?? null
      if (event === 'SIGNED_IN' && nextId && nextId !== knownUserId) {
        logEvent('login_success', { method: session.user.app_metadata?.provider ?? 'unknown' })
      }
      knownUserId = nextId
      setUser(session?.user ?? null)
    })

    return () => subscription.unsubscribe()
  }, [])

  async function signUp(email, password) {
    const { data, error } = await supabase.auth.signUp({ email, password })
    if (error) throw error
    return data
  }

  async function signIn(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
    return data
  }

  /**
   * switchAccount — "다른 카카오 계정으로" 를 눌렀을 때만 true.
   * 로그인 창은 폰의 크롬 탭이라 크롬에 남은 카카오 세션으로 묻지 않고 들어간다 (평소엔 이게 편하다).
   * 다른 서비스에서 다른 카카오 계정으로 로그인해 두면 그 계정으로 붙어 버려 원래 계정으로 돌아올 길이
   * 없었다 (실기기) → 그때만 아이디·비밀번호를 다시 묻는다. 매번 묻게 하면 불편하다 (대표 결정)
   */
  async function signInWithKakao({ switchAccount = false } = {}) {
    if (IS_NATIVE) {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'kakao',
        options: {
          redirectTo: 'com.ogutalk.app://login-callback',
          skipBrowserRedirect: true,
          ...(switchAccount && { queryParams: { prompt: 'login' } }),
        },
      })
      if (error) throw error
      if (!data?.url) return data
      try {
        const { Browser } = await import('@capacitor/browser')
        await Browser.open({ url: data.url })
      } catch (e) {
        console.error('[OAuth] Browser 플러그인 실패, window.open fallback:', e)
        window.open(data.url, '_system')
      }
      return data
    } else {
      // 웹: 일반 OAuth 리다이렉트
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'kakao',
        options: {
          redirectTo: window.location.origin + '/auth/callback',
          // 웹은 카카오톡 인앱 브라우저에서도 열린다 — 거기선 prompt=login 이 지원되지 않아
          // 로그인된 계정이 둘 이상일 때 고르게 하는 select_account 를 쓴다
          ...(switchAccount && { queryParams: { prompt: 'select_account' } }),
        },
      })
      if (error) throw error
      return data
    }
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut()
    if (error) throw error
  }

  // 비밀번호 재설정 메일 발송
  // 사용자가 이메일 링크 클릭 → /reset-password 페이지로 이동 → 새 비번 설정
  async function resetPassword(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: 'https://ogutalk.vercel.app/reset-password',
    })
    if (error) throw error
  }

  // 새 비번으로 변경 (resetPassword 메일 클릭 후 세션에서 호출)
  async function updatePassword(newPassword) {
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    if (error) throw error
  }

  // 계정 삭제 — Edge Function 'delete-account' 호출
  // (Edge Function이 사용자 데이터 + auth 계정 모두 삭제)
  async function deleteAccount() {
    const { data, error } = await supabase.functions.invoke('delete-account')
    if (error) throw error
    if (data?.error) throw new Error(data.error)
    // 클라이언트 세션도 정리
    await supabase.auth.signOut()
    return data
  }

  return { user, loading, signUp, signIn, signInWithKakao, signOut, resetPassword, updatePassword, deleteAccount }
}
