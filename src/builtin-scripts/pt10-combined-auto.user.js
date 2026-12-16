// ==UserScript==
// @name         Auto Issue Combined PT10 Challan, Handle Prompts, & Close Window
// @namespace    Violentmonkey Scripts
// @match        http://116.0.52.52:82/TaxReports/PaymentDetails?PropertyId*
// @run-at       document-idle
// @grant        none
// @version      1.8
// @author       -
// @description  Automates the process of issuing PT10, handles any prompts, and closes the window after completion
// ==/UserScript==

(function () {
    'use strict';

    if (window.top !== window.self) return;
    if (window.__abPt10CombinedLoaded) return;
    window.__abPt10CombinedLoaded = true;

    // Override alert, confirm, and prompt to automatically accept them
    function overridePrompts() {
        window.alert = function (msg) {
            console.log('Alert overridden: ' + msg);
        };

        window.confirm = function (msg) {
            console.log('Confirm overridden: ' + msg);
            return true;
        };

        window.prompt = function (msg, defaultVal) {
            console.log('Prompt overridden: ' + msg);
            return defaultVal || '';
        };
    }

    function run() {
        overridePrompts();
        window.scrollBy(0, 3000);

        setTimeout(function () {
            const radioButton = document.querySelector('input[name="Rtype"][value="1"]');
            if (radioButton) {
                radioButton.checked = true;

                const issueButton = document.querySelector('#btnGeneratePT10');
                if (issueButton) {
                    issueButton.click();

                    setTimeout(function () {
                        const nocCheckbox = document.querySelector('#cbNOC');
                        if (nocCheckbox) {
                            nocCheckbox.style.display = 'block';
                            nocCheckbox.disabled = false;
                            nocCheckbox.click();
                            nocCheckbox.checked = true;

                            if (typeof EnableIssuept10 === 'function') {
                                EnableIssuept10();
                            }

                            setTimeout(function () {
                                const btnNOC = document.querySelector('#btnNOC');
                                if (btnNOC) {
                                    btnNOC.style.display = 'block';
                                    overridePrompts();
                                    btnNOC.click();

                                    if (typeof GenertePT10 === 'function') {
                                        GenertePT10();
                                    }

                                    setTimeout(function () {
                                        window.close();
                                    }, 30000);
                                } else {
                                    console.log('btnNOC not found');
                                }
                            }, 2000);
                        } else {
                            console.log('NOC checkbox not found');
                        }
                    }, 2000);
                }
            }
        }, 2000);
    }

    if (document.readyState === 'complete') run();
    else window.addEventListener('load', run, { once: true });
})();
