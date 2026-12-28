import { DebugLogger } from '@affine/debug';

import type { Workspace } from '../modules/workspace';

const logger = new DebugLogger('workshop-cover');

// Original, lightweight illustration. The actual examples below it are
// native editable blocks, not flattened pictures.
const cover = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="270" viewBox="0 0 900 270">
  <rect x="0" y="0" width="900" height="270" rx="26" fill="#F4F3FF"/>
  <circle cx="87" cy="47" r="13" fill="#F6C453"/><circle cx="840" cy="217" r="21" fill="#B6E9D7"/>
  <path d="M75 199C100 243 176 233 205 198M710 63C750 23 808 46 825 90" fill="none" stroke="#8479D9" stroke-width="4" stroke-linecap="round" stroke-dasharray="6 10"/>
  <g transform="translate(132 46) rotate(-8 105 85)">
    <rect x="5" y="8" width="210" height="170" rx="16" fill="#B5C8F6"/>
    <rect width="210" height="170" rx="16" fill="#FFFFFF" stroke="#C1CEF4" stroke-width="2"/>
    <rect x="20" y="20" width="66" height="12" rx="6" fill="#466EDD"/>
    <rect x="20" y="47" width="165" height="8" rx="4" fill="#D6DEF2"/>
    <rect x="20" y="67" width="119" height="8" rx="4" fill="#D6DEF2"/>
    <rect x="20" y="94" width="171" height="55" rx="9" fill="#DEE9FF"/>
    <rect x="32" y="107" width="17" height="17" rx="4" fill="#466EDD"/><path d="m36 115 4 4 7-8" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round"/>
    <rect x="58" y="110" width="105" height="7" rx="4" fill="#7595E6"/>
    <rect x="32" y="130" width="17" height="17" rx="4" fill="#fff"/><rect x="58" y="133" width="74" height="7" rx="4" fill="#AEC5F4"/>
  </g>
  <g transform="translate(350 27) rotate(4 106 108)">
    <rect x="6" y="8" width="213" height="207" rx="16" fill="#D1C2F6"/>
    <rect width="213" height="207" rx="16" fill="#FFFFFF" stroke="#D8CEF8" stroke-width="2"/>
    <path d="M56 70h52q15 0 15 15v20m0 0v30q0 15 15 15h28" fill="none" stroke="#8870D2" stroke-width="4" stroke-linecap="round"/>
    <circle cx="49" cy="70" r="23" fill="#D9C9FF"/><rect x="97" y="88" width="59" height="35" rx="9" fill="#BBAEF3"/>
    <path d="m166 132 22 17-22 17-22-17z" fill="#F7CF74"/>
    <path d="M31 158q20-37 40 0t40 0" fill="none" stroke="#E8B444" stroke-width="11" stroke-linecap="round" opacity=".8"/>
    <path d="M31 30l7 8 15-19" fill="none" stroke="#52B991" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  <g transform="translate(580 58) rotate(8 99 76)">
    <rect x="5" y="8" width="202" height="156" rx="16" fill="#B3DFD1"/>
    <rect width="202" height="156" rx="16" fill="#FFFFFF" stroke="#BFE7DA" stroke-width="2"/>
    <rect x="17" y="18" width="168" height="30" rx="7" fill="#D6F2E8"/>
    <path d="M17 33h168M62 18v30M112 18v30M156 18v30" fill="none" stroke="#9BD1BD" stroke-width="2"/>
    <path d="M22 131h158M22 131V66" fill="none" stroke="#BCD4CD" stroke-width="2" stroke-linecap="round"/>
    <rect x="40" y="95" width="29" height="36" rx="4" fill="#69BFA2"/>
    <rect x="85" y="78" width="29" height="53" rx="4" fill="#2C9B7A"/>
    <rect x="130" y="68" width="29" height="63" rx="4" fill="#A2DCCA"/>
    <path d="m55 83 45-18 44-10" fill="none" stroke="#466EDD" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  <path d="M86 120l7 12 13 3-10 9 2 14-12-7-12 7 3-14-10-9 13-3z" fill="#F5C152"/>
  <path d="M808 123l21-12m-5 40 23 5M292 22l6-14" stroke="#795BCC" stroke-width="4" stroke-linecap="round"/>
</svg>`;

export async function prepareWorkshopCover(workspace: Workspace) {
  try {
    return await workspace.docCollection.blobSync.set(
      new Blob([cover], { type: 'image/svg+xml' })
    );
  } catch (error) {
    // The sample remains useful even when blob storage is unavailable.
    logger.warn('Could not save the welcome illustration', error);
    return undefined;
  }
}
