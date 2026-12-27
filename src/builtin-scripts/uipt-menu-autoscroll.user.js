// ==UserScript==
// @name         UIPT: Action Popover Auto-Scroll
// @namespace    autobrow
// @version      1.0.0
// @author       Autobrow
// @description  Lightweight utility on UIPT Property Search that smoothly reveals clipped row action popovers and sub-popovers without breaking hover.
// @match        http://116.0.52.52:82/Property/SearchProperty*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    if (window.__abUiptMenuAutoScrollInit) return;
    window.__abUiptMenuAutoScrollInit = true;
    if (window.top !== window.self) return;

    const ROUTE_RE = /^\/Property\/SearchProperty/i;
    const SPACER_ID = 'ab-uipt-menu-scroll-spacer';
    const BOTTOM_MARGIN = 18;
    const TOP_MARGIN = 12;
    const SCROLL_DURATION_MS = 480;
    const SUBMENU_TRANSITION = 'margin-top 320ms cubic-bezier(0.22, 1, 0.36, 1)';

    let activeRaf = 0;
    let spacerRemoveTimer = null;
    let menuObserver = null;
    let bodyObserver = null;
    let observedMenu = null;
    let pendingCheckRaf = 0;

    function isReducedMotion() {
        try {
            return Boolean(
                window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
            );
        } catch (e) {
            return false;
        }
    }

    function isVisible(el) {
        if (!el || !el.isConnected) return false;
        const st = getComputedStyle(el);
        return st.display !== 'none' && st.visibility !== 'hidden' && el.getClientRects().length > 0;
    }

    function cancelScrollAnim() {
        if (activeRaf) {
            cancelAnimationFrame(activeRaf);
            activeRaf = 0;
        }
    }

    function smoothScrollTo(targetY) {
        cancelScrollAnim();
        const startY = window.scrollY;
        const destY = Math.max(0, targetY);
        const delta = destY - startY;
        if (Math.abs(delta) < 2) return;
        if (isReducedMotion()) {
            window.scrollTo(window.scrollX, destY);
            return;
        }
        const startedAt = performance.now();
        const step = now => {
            const elapsed = now - startedAt;
            const t = Math.min(1, elapsed / SCROLL_DURATION_MS);
            const eased = 1 - Math.pow(1 - t, 3);
            window.scrollTo(window.scrollX, startY + delta * eased);
            if (t < 1) {
                activeRaf = requestAnimationFrame(step);
            } else {
                activeRaf = 0;
            }
        };
        activeRaf = requestAnimationFrame(step);
    }

    function ensureScrollRoom(extraPx) {
        if (extraPx <= 0) return;
        const docEl = document.documentElement;
        const maxNativeScroll = Math.max(0, docEl.scrollHeight - window.innerHeight);
        const currentRoom = Math.max(0, maxNativeScroll - window.scrollY);
        if (currentRoom >= extraPx) return;

        const needed = Math.ceil(extraPx - currentRoom + 12);
        clearTimeout(spacerRemoveTimer);
        spacerRemoveTimer = null;

        let spacer = document.getElementById(SPACER_ID);
        if (!spacer) {
            const host = document.querySelector('.MainContainer') || document.body;
            if (!host) return;
            spacer = document.createElement('div');
            spacer.id = SPACER_ID;
            spacer.setAttribute('aria-hidden', 'true');
            spacer.style.pointerEvents = 'none';
            spacer.style.visibility = 'hidden';
            spacer.style.width = '1px';
            spacer.style.clear = 'both';
            spacer.style.height = '0px';
            host.appendChild(spacer);
        }
        const prevHeight = parseFloat(spacer.style.height) || 0;
        const nextHeight = Math.max(prevHeight, Math.ceil(prevHeight + needed));
        spacer.style.height = nextHeight + 'px';
    }

    function removeSpacerDebounced() {
        clearTimeout(spacerRemoveTimer);
        spacerRemoveTimer = setTimeout(() => {
            spacerRemoveTimer = null;
            const spacer = document.getElementById(SPACER_ID);
            if (spacer) spacer.remove();
        }, 180);
    }

    function resetSubmenuShifts(menu) {
        if (!menu) return;
        const subs = menu.querySelectorAll('ul.actionContextSubMenu');
        for (let i = 0; i < subs.length; i++) {
            const sub = subs[i];
            if (sub.dataset.abOrigMarginTop !== undefined) {
                sub.style.transition = '';
                sub.style.marginTop = '';
                delete sub.dataset.abOrigMarginTop;
            }
        }
    }

    function revealClippedMenuAndSubmenus() {
        if (!ROUTE_RE.test(location.pathname)) return;
        const menu = document.getElementById('contextMenu');
        if (!menu || !isVisible(menu)) {
            if (menu) resetSubmenuShifts(menu);
            removeSpacerDebounced();
            return;
        }

        clearTimeout(spacerRemoveTimer);
        spacerRemoveTimer = null;

        const subs = menu.querySelectorAll('ul.actionContextSubMenu');
        let anyVisibleSub = false;
        let maxRemainingOverflow = 0;

        for (let i = 0; i < subs.length; i++) {
            const sub = subs[i];
            if (!isVisible(sub)) {
                if (sub.dataset.abOrigMarginTop !== undefined) {
                    sub.style.transition = '';
                    sub.style.marginTop = '';
                    delete sub.dataset.abOrigMarginTop;
                }
                continue;
            }
            anyVisibleSub = true;

            if (sub.dataset.abOrigMarginTop === undefined) {
                const computed = parseFloat(getComputedStyle(sub).marginTop);
                sub.dataset.abOrigMarginTop = String(Number.isFinite(computed) ? computed : -32);
            }
            const origMargin = parseFloat(sub.dataset.abOrigMarginTop) || -32;
            const subRect = sub.getBoundingClientRect();
            const overflow = subRect.bottom - (window.innerHeight - BOTTOM_MARGIN);
            if (overflow <= 2) continue;

            const parentLi = sub.closest('li');
            const liRect = parentLi ? parentLi.getBoundingClientRect() : subRect;
            const roomAbove = Math.max(0, subRect.top - TOP_MARGIN);
            const hoverSafeShift = Math.max(0, subRect.bottom - (liRect.top + 8));
            const upShift = Math.min(overflow, roomAbove, hoverSafeShift);

            if (upShift > 2) {
                const currentMargin = parseFloat(getComputedStyle(sub).marginTop);
                const base = Number.isFinite(currentMargin) ? currentMargin : origMargin;
                const targetMargin = Math.max(origMargin - roomAbove, base - upShift);
                sub.style.transition = isReducedMotion() ? '' : SUBMENU_TRANSITION;
                sub.style.marginTop = Math.round(targetMargin) + 'px';
            }

            const remaining = overflow - upShift;
            if (remaining > maxRemainingOverflow) {
                maxRemainingOverflow = remaining;
            }
        }

        if (!anyVisibleSub) {
            const menuRect = menu.getBoundingClientRect();
            const menuOverflow = menuRect.bottom - (window.innerHeight - BOTTOM_MARGIN);
            if (menuOverflow > 2) {
                ensureScrollRoom(menuOverflow);
                smoothScrollTo(window.scrollY + menuOverflow);
            }
            return;
        }

        if (maxRemainingOverflow > 2) {
            ensureScrollRoom(maxRemainingOverflow);
            smoothScrollTo(window.scrollY + maxRemainingOverflow);
        }
    }

    function scheduleCheck() {
        if (pendingCheckRaf) return;
        pendingCheckRaf = requestAnimationFrame(() => {
            pendingCheckRaf = 0;
            revealClippedMenuAndSubmenus();
        });
    }

    function bindMenuObserver() {
        const menu = document.getElementById('contextMenu');
        if (menu === observedMenu) return;
        if (menuObserver) {
            menuObserver.disconnect();
            menuObserver = null;
        }
        observedMenu = menu;
        if (!menu || typeof MutationObserver !== 'function') return;
        menuObserver = new MutationObserver(() => {
            scheduleCheck();
        });
        menuObserver.observe(menu, {
            attributes: true,
            attributeFilter: ['style', 'class'],
            subtree: true,
        });
    }

    function teardownObservers() {
        cancelScrollAnim();
        if (pendingCheckRaf) {
            cancelAnimationFrame(pendingCheckRaf);
            pendingCheckRaf = 0;
        }
        if (menuObserver) {
            menuObserver.disconnect();
            menuObserver = null;
        }
        observedMenu = null;
        if (bodyObserver) {
            bodyObserver.disconnect();
            bodyObserver = null;
        }
        const spacer = document.getElementById(SPACER_ID);
        if (spacer) spacer.remove();
    }

    function startObservers() {
        if (!ROUTE_RE.test(location.pathname)) {
            teardownObservers();
            return;
        }
        bindMenuObserver();
        if (!bodyObserver && document.body && typeof MutationObserver === 'function') {
            bodyObserver = new MutationObserver(() => {
                if (!observedMenu || !observedMenu.isConnected) {
                    bindMenuObserver();
                }
            });
            bodyObserver.observe(document.body, { childList: true, subtree: true });
        }
    }

    // Cancel automatic scroll immediately if user interacts with scroll controls
    window.addEventListener('wheel', cancelScrollAnim, { passive: true });
    window.addEventListener('touchstart', cancelScrollAnim, { passive: true });
    window.addEventListener('keydown', ev => {
        if (
            ev.key === 'ArrowUp' ||
            ev.key === 'ArrowDown' ||
            ev.key === 'PageUp' ||
            ev.key === 'PageDown' ||
            ev.key === 'Home' ||
            ev.key === 'End' ||
            ev.key === ' '
        ) {
            cancelScrollAnim();
        }
    }, { passive: true });

    document.addEventListener('click', ev => {
        if (!ROUTE_RE.test(location.pathname)) return;
        const target = ev.target;
        if (target && target.closest && target.closest('button.btnAction')) {
            setTimeout(() => {
                bindMenuObserver();
                scheduleCheck();
            }, 40);
        }
    }, true);

    document.addEventListener('mouseover', ev => {
        if (!ROUTE_RE.test(location.pathname)) return;
        const target = ev.target;
        if (target && target.closest && target.closest('#contextMenu li')) {
            scheduleCheck();
        }
    }, true);

    window.addEventListener('autobrow:spa-nav', () => {
        if (ROUTE_RE.test(location.pathname)) startObservers();
        else teardownObservers();
    });

    startObservers();
})();
