import '@puckeditor/core/puck.css';

import type {Data} from '@puckeditor/core';
import {Render} from '@puckeditor/core';
import type {PublicLandingPageConfig} from '@merlin/types';
import type {GetServerSideProps} from 'next';

import {LandingPagePublicHead} from '../../../components/LandingPagePublicHead';
import {API_URI, DASHBOARD_URI} from '../../../lib/constants';
import {puckConfig} from '../../../lib/puck/config';
import {buildHtmlDocument} from '../../../lib/puck/html/document';
import {normalizePuckData} from '../../../lib/puck/normalize-data';

interface PreviewLandingPageProps {
  config?: PublicLandingPageConfig;
}

export default function PreviewLandingPage({config}: PreviewLandingPageProps) {
  if (!config) {
    return null;
  }

  const pageUrl = `${DASHBOARD_URI}/p/${config.slug}`;
  return (
    <>
      <LandingPagePublicHead name={config.name} publicId={config.publicId} pageUrl={pageUrl} settings={config.settings} />
      <Render config={puckConfig} data={normalizePuckData(config.data) as Data} />
    </>
  );
}

export const getServerSideProps: GetServerSideProps<PreviewLandingPageProps> = async ctx => {
  const token = ctx.params?.token;
  if (!token || typeof token !== 'string') {
    return {notFound: true};
  }

  try {
    const response = await fetch(`${API_URI}/landing-pages/preview/${encodeURIComponent(token)}`);
    if (!response.ok) {
      return {notFound: true};
    }

    const config = (await response.json()) as PublicLandingPageConfig;
    ctx.res.setHeader('Cache-Control', 'private, no-store');
    ctx.res.setHeader('X-Robots-Tag', 'noindex');

    if (config.kind === 'HTML') {
      const html = buildHtmlDocument({
        data: config.data,
        settings: config.settings,
        pageUrl: `${DASHBOARD_URI}/p/${config.slug}`,
        name: config.name,
        includeTracking: false,
        previewToken: token,
        robotsNoindex: true,
      });
      ctx.res.setHeader('Content-Type', 'text/html; charset=utf-8');
      ctx.res.statusCode = 200;
      ctx.res.end(html);
      return {props: {}};
    }

    return {props: {config}};
  } catch {
    return {notFound: true};
  }
};
