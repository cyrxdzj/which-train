// ==UserScript==
// @name         哪辆火车
// @namespace    http://tampermonkey.net/
// @version      1.1
// @description  在12306余票查询页面上收集所有车次号，并从 api.rail.re 获取车底信息打印到控制台（哪辆火车）
// @author       cyrxdzj
// @match        https://kyfw.12306.cn/otn/leftTicket/init*
// @icon         data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    // 存储 DOM ID（下划线之前的部分）到车次号的映射，供后续使用
    var trainIdMap = {};

    /**
     * 从页面中收集所有车次号，并建立 DOM ID 到车次号的映射
     * 返回去重后的车次号列表（逗号分隔）
     */
    function collectTrainInfo() {
        var numberElements = document.querySelectorAll('.ticket-info .number');
        var numberSet = new Set();
        numberElements.forEach(function(el) {
            var trainNo = el.textContent.trim();
            if (!trainNo) {
                return;
            }
            numberSet.add(trainNo);
            // 从 id 中提取下划线之前的部分作为 DOM ID
            var domId = el.id.split('_')[0];
            if (domId) {
                trainIdMap[domId] = trainNo;
            }
        });
        return Array.from(numberSet).join(',');
    }

    var emuColorRules = [
        ['#D52', /MTR/],
        ['#080', /^CR200J/],
        ['#222', /^CRH(1|380D)/],
        ['#222', /^CRH2(G|.-?246[0-5])/],
        ['#E58', /^CRH6F-?A/],
        ['#F62', /^CRH6/],
        ['#999', /^CRH380A/],
        ['#F10', /Z|AF-?C|^CRH3A-?A/],
        ['#B01', /AF/],
        ['#B85', /BF|^CRH3A/],
    ];

    /**
     * 根据 emu_no 返回对应的颜色，未匹配时返回空字符串
     */
    function getEmuColor(emuNo) {
        for (var i = 0; i < emuColorRules.length; i++) {
            if (emuColorRules[i][1].test(emuNo)) {
                return emuColorRules[i][0];
            }
        }
        return '';
    }

    /**
     * 将 api.rail.re 返回的车底信息应用到页面上
     * 查找所有 class 为 ls 的 div，提取其 id 下划线前的部分作为 domID，
     * 若对应车次有 emu_no，则将 div 内 "当日到达" 的 span 替换为 emu_no
     */
    function applyTrainInfo(data) {
        if (!Array.isArray(data)) {
            return;
        }
        var emuMap = {};
        data.forEach(function(item) {
            if (item.train_no && item.emu_no) {
                emuMap[item.train_no] = item.emu_no;
            }
        });
        var lsDivs = document.getElementsByClassName('ls');
        for (var i = 0; i < lsDivs.length; i++) {
            var lsDiv = lsDivs[i];
            var domId = lsDiv.id.split('_')[0];
            if (!domId) {
                continue;
            }
            var trainNo = trainIdMap[domId];
            if (!trainNo) {
                continue;
            }
            var emuNo = emuMap[trainNo];
            if (!emuNo) {
                continue;
            }
            // 只允许字母、数字、连字符、下划线，防止恶意内容
            emuNo = emuNo.replace(/[^a-zA-Z0-9_-]/g, '');
            if (!emuNo) {
                continue;
            }
            var spans = lsDiv.querySelectorAll('span');
            for (var j = 0; j < spans.length; j++) {
                var originalText = spans[j].textContent.trim();
                if (originalText === '当日到达' || originalText === '次日到达') {
                    spans[j].textContent = emuNo;
                    spans[j].setAttribute('title', originalText);
                    var color = getEmuColor(emuNo);
                    if (color) {
                        spans[j].style.color = color;
                    }
                    break;
                }
            }
        }
    }

    /**
     * 调用 api.rail.re 接口获取车底信息并打印到控制台
     */
    function fetchTrainInfo(trainNumbers) {
        if (!trainNumbers) {
            return;
        }
        var xhr = new XMLHttpRequest();
        xhr.open('GET', 'https://api.rail.re/train/' + encodeURIComponent(trainNumbers), true);
        xhr.onload = function() {
            if (xhr.status === 200) {
                try {
                    var data = JSON.parse(xhr.responseText);
                    console.log('【哪辆火车】车底信息：', data);
                    console.log('【哪辆火车】DOM ID 映射表：', trainIdMap);
                    applyTrainInfo(data);
                } catch (e) {
                    console.error('【哪辆火车】解析返回数据失败：', e);
                }
            } else {
                console.error('【哪辆火车】请求失败，状态码：' + xhr.status);
            }
        };
        xhr.onerror = function() {
            console.error('【哪辆火车】网络请求出错');
        };
        xhr.send();
    }

    /**
     * 调整页面布局，为显示 emu_no 腾出空间
     *
     * 注意：12306 在打开经停站弹窗 success 回调里会执行
     *   $(".ticket-info").filter("div").attr("style", "");
     * 把所有车次信息单元格的行内样式清空。如果宽度写在 style 属性上，
     * 会被一并抹掉；此时 .ls 仍是 92px，总宽度超出 354px 的 .ticket-info，
     * 导致「历时」列换行到车次下方、行高翻倍、整张表错位。
     * 因此宽度必须用带 !important 的样式表规则，不能依赖行内样式。
     */
    var LAYOUT_STYLE_ID = 'which-train-layout-style';

    function ensureLayoutStyle() {
        if (document.getElementById(LAYOUT_STYLE_ID)) {
            return;
        }
        var style = document.createElement('style');
        style.id = LAYOUT_STYLE_ID;
        style.textContent =
            '.t-list td .ticket-info { width: 374px !important; }' +
            '.t-list td .ticket-info .ls { width: 92px !important; }';
        (document.head || document.documentElement).appendChild(style);
    }

    /**
     * 调整表头「历时」列宽，使其与加宽后的车次信息单元格（374px）对齐
     */
    function adjustLayout() {
        ensureLayoutStyle();
        var ths = document.querySelectorAll('th');
        for (var i = 0; i < ths.length; i++) {
            if (ths[i].innerText.trim() === '历时') {
                ths[i].setAttribute('width', '102');
            }
        }
    }

    /**
     * 检查页面中的车次号列表是否有变化，如有变化则发起请求
     */
    var previousTrainNumbers = '';

    function checkAndFetch() {
        var currentNumbers = collectTrainInfo();
        if (!currentNumbers) {
            return;
        }
        // 表头可能在列表重新渲染时被重置，所以即使车次没变也要校准布局
        adjustLayout();
        if (currentNumbers !== previousTrainNumbers) {
            previousTrainNumbers = currentNumbers;
            fetchTrainInfo(currentNumbers);
        }
    }

    // 防抖：等待DOM稳定后再发起请求
    var debounceTimer = null;

    function debouncedCheck() {
        if (debounceTimer) {
            clearTimeout(debounceTimer);
        }
        debounceTimer = setTimeout(function() {
            checkAndFetch();
        }, 500);
    }

    // 使用 MutationObserver 监听 DOM 变化
    var observer = new MutationObserver(function(mutations) {
        for (var i = 0; i < mutations.length; i++) {
            var mutation = mutations[i];
            if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
                for (var j = 0; j < mutation.addedNodes.length; j++) {
                    var node = mutation.addedNodes[j];
                    if (node.nodeType === 1) {
                        if (node.classList && node.classList.contains('ticket-info')) {
                            debouncedCheck();
                            return;
                        }
                        if (node.querySelector && node.querySelector('.ticket-info')) {
                            debouncedCheck();
                            return;
                        }
                    }
                }
            }
        }
    });

    observer.observe(document.body, {
        childList: true,
        subtree: true
    });

    // 页面加载完成后立即检查一次
    window.addEventListener('load', function() {
        debouncedCheck();
    });
})();
