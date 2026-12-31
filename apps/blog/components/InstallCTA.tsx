'use client';

import { type LangKey, t, toShortLang } from '@/lib/i18n';
import { asset, localizedShot, storeBadge } from '@/lib/site';
import {
  PLAY_STORE_URL, appLinkFor, appStoreUrlFor, destinationOf, learnMoreHref, learnMoreLabel, storeOf, trackGaEvent, useMobileOS,
} from '@/lib/download-links';
import { contextualCta } from '@/lib/cta-copy';

interface Props {
  lang: LangKey;
  articleId: string;
  /** 맞춤 문구 조회용(lib/cta-copy.ts) — inline 블록 제목에만 쓴다. */
  slug?: string;
  variant?: 'inline' | 'sticky';
}

/**
 * PRD §16.2 — Button.primary 정량 spec.
 * inline: 화면당 1개. sticky: mobile only (md:hidden), 화면당 1개. 합계 ≤ 2.
 */
export default function InstallCTA({ lang, articleId, slug, variant = 'inline' }: Props) {
  const os = useMobileOS();
  const context = { lang, article_id: articleId };

  if (variant === 'sticky') {
    // PC 에선 md:hidden 으로 안 보이지만, 판정 전·데스크톱 폴백은 웹앱이다.
    // 2026-12-31 대표 결정: 스토어 직행으로 되돌림. 11/13 홈 경유 후 블로그 조회 1,000당 설치 1.90 → 0.53.
    const placement = 'blog_sticky';
    // Figma 영상/이미지 리소스 882-24264 — 흰 그라디언트+블러 바 위 검정 알약 버튼, 뒤에 라임→시안 글로우,
    // 버튼 위로 캐릭터 3종이 고개를 내민다(기사·공룡은 버튼 뒤, 빼꼼은 버튼 앞).
    // 버튼 폭은 문구가 정한다(영어판 폭이 최소, 긴 언어는 그만큼 늘어남). 스페이서는 바가 푸터 끝을 가리지 않게 한다.
    return (
      <>
        <div className="md:hidden sticky-cta-spacer" aria-hidden />
        <div className="md:hidden sticky-cta-bar">
          <div className="cta-pill">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="cta-pill__char cta-pill__char--knight" src={asset('/cta/knight.webp')} alt="" width={67} height={70} loading="lazy" decoding="async" aria-hidden />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="cta-pill__char cta-pill__char--dino" src={asset('/cta/dino.webp')} alt="" width={70} height={70} loading="lazy" decoding="async" aria-hidden />
            <a
              href={appLinkFor(os, placement)}
              onClick={() => trackGaEvent('start_free_click', {
                ...context, link_location: placement, destination: destinationOf(os),
              })}
              className="sticky-cta-btn"
            >
              {t(lang, 'installCta')}
            </a>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="cta-pill__char cta-pill__char--peek" src={asset('/cta/peek.webp')} alt="" width={63} height={60} loading="lazy" decoding="async" aria-hidden />
          </div>
        </div>
      </>
    );
  }

  const placement = 'blog_article';
  const ctx = slug ? contextualCta(slug, toShortLang(lang)) : null;
  // app.aihavit.com 은 누른 배지가 아니라 기기 OS 로 스토어를 고른다. 배지가 기기와 다르면(Android 에서 App Store 배지)
  // 직링크로 보내 누른 스토어가 열리게 한다 — 그 기기에선 어차피 설치할 수 없어 귀속할 것도 없다.
  const badgeHref = (store: 'app_store' | 'google_play', directUrl: string) =>
    os && storeOf(os) === store ? appLinkFor(os, placement) : directUrl;
  const onBadgeClick = (store: 'app_store' | 'google_play') => () =>
    trackGaEvent('store_badge_click', { ...context, store, link_location: placement, cta_variant: ctx ? 'contextual' : 'default' });

  return (
    /* 아티클 하단 전환 블록.
       종전에는 라임→올리브 그라디언트 박스에 "📱 App Store / Play Store" 라는
       텍스트 버튼 하나였다. 이모지가 스토어 배지를 대신하고 있어서 실제 배포
       채널로 읽히지 않았고, 색도 브랜드 라임(#d4ff50)과 다르게 보였다.
       마케팅 사이트(aihavit.com)의 final-cta 와 같은 구성으로 맞춘다 —
       플랫 라임 + 실제 스토어 배지 + 앱 화면. */
    <div className="install-cta">
      <div className="install-cta__text">
        {/* 판이 브랜드 라임(#d4ff50)인데 마크의 그라디언트 바도 같은 #D4FF50 에서
            시작한다. 그냥 올리면 바 왼쪽과 점이 배경에 묻혀 마크가 잘려 보이므로,
            이메일 헤더(apps/web/public/email)와 같은 흰 칩을 깔아 분리한다. */}
        <span className="install-cta__brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={asset('/havit-logo.svg')} alt="HAVIT" width={264} height={163} loading="lazy" decoding="async" />
        </span>
        <p className="install-cta__title">{ctx?.title ?? t(lang, 'installCta')}</p>
        <p className="install-cta__sub">{t(lang, 'installCtaSub')}</p>
        <a
          href={learnMoreHref(toShortLang(lang), placement)}
          onClick={() => trackGaEvent('learn_more_click', { ...context, link_location: placement, destination: 'homepage' })}
          className="install-cta__learn"
        >
          {learnMoreLabel(toShortLang(lang))}
        </a>
        <div className="install-cta__badges">
          <a href={badgeHref('app_store', appStoreUrlFor(lang))} onClick={onBadgeClick('app_store')} target="_blank" rel="noopener" className="install-cta__badge" aria-label="App Store">
            {/* 수 KB 고정 크기 배지라 next/image 최적화 이득이 없다. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={storeBadge(toShortLang(lang), 'app_store')} alt="Download on the App Store" width={168} height={56} loading="lazy" decoding="async" />
          </a>
          <a href={badgeHref('google_play', PLAY_STORE_URL)} onClick={onBadgeClick('google_play')} target="_blank" rel="noopener" className="install-cta__badge" aria-label="Google Play">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={storeBadge(toShortLang(lang), 'google_play')} alt="Get it on Google Play" width={189} height={56} loading="lazy" decoding="async" />
          </a>
        </div>
      </div>
      <div className="install-cta__shot" aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={localizedShot(toShortLang(lang), '/app-preview.webp')} alt="HAVIT" width={330} height={670} loading="lazy" />
      </div>
    </div>
  );
}
