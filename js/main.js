'use strict';

// 集計対象外のタブ
const IGNORED_TABS = ['[雑談]', '[情報]'];
// 総合結果の表示名
const TOTAL_LABEL = '総合結果';

const SINGLE_ROLL_PATTERN = /【(.+?)】.*＞\s*(\d+)/;
const MULTI_ROLL_PATTERN = /^x(\d+)[\s\S]*?【(.+?)】/;

// HTMLに埋め込む文字列をエスケープする
function escapeHtml(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatRate(count, total) {
    return ((count / total) * 100).toFixed(2) + '%';
}

function createPlayerResult() {
    return {
        totalDiceCount: 0,
        successCount: 0,
        specialCount: 0,
        criticalSuccessCount: 0,
        failureCount: 0,
        fumbleCount: 0,
        criticalSuccessResults: {},
        fumbleResults: {}
    };
}

// 【】で囲まれていない技能名を【】で囲む
function normalizeSkillFormat(resultText) {
    if (/【.+?】/.test(resultText)) {
        return resultText;
    }

    const skillMatch = resultText.match(/<=\d+\s+(.+?)\s+\(1D100<=/i);
    if (skillMatch) {
        const skillName = skillMatch[1].trim();
        return resultText.replace(skillName, '【' + skillName + '】');
    }

    return resultText;
}

function pushSkillResult(results, skill, diceResult) {
    results[skill] = results[skill] || [];
    results[skill].push(diceResult);
}

// 1回分のロール結果を集計する
function countSingleRoll(result, totals, resultText) {
    const match = normalizeSkillFormat(resultText).match(SINGLE_ROLL_PATTERN);
    if (!match) return;

    const skill = match[1];
    const diceResult = parseInt(match[2], 10);

    result.totalDiceCount++;
    totals.totalDiceCount++;

    if (resultText.includes('決定的成功/スペシャル')) {
        result.specialCount++;
        result.criticalSuccessCount++;
        totals.criticalSuccessCount++;
    } else if (resultText.includes('決定的成功')) {
        result.criticalSuccessCount++;
        totals.criticalSuccessCount++;
    } else if (resultText.includes('成功')) {
        result.successCount++;
    } else if (resultText.includes('致命的失敗')) {
        result.fumbleCount++;
        totals.fumbleCount++;
    } else if (resultText.includes('失敗')) {
        result.failureCount++;
    }

    if (resultText.includes('決定的成功')) {
        pushSkillResult(result.criticalSuccessResults, skill, diceResult);
    } else if (resultText.includes('致命的失敗')) {
        pushSkillResult(result.fumbleResults, skill, diceResult);
    }
}

// CCFOLIAのログHTMLを解析して、プレイヤーごとの集計結果を返す
function analyzeLog(contents) {
    const doc = new DOMParser().parseFromString(contents, 'text/html');
    const paragraphs = doc.getElementsByTagName('p');

    const players = {};
    const totals = { totalDiceCount: 0, criticalSuccessCount: 0, fumbleCount: 0 };

    for (const p of paragraphs) {
        const spans = p.getElementsByTagName('span');
        // タブ・名前・本文の3つが揃っていない行は対象外
        if (spans.length < 3) continue;

        const tab = spans[0].textContent.trim();
        if (IGNORED_TABS.includes(tab)) continue;

        const name = spans[1].textContent.trim();
        const raw = spans[2].textContent.trim();
        const normalizedRaw = normalizeSkillFormat(raw);

        const singleMatch = normalizedRaw.match(SINGLE_ROLL_PATTERN);
        const multiMatch = raw.match(MULTI_ROLL_PATTERN);
        if (!singleMatch && !multiMatch) continue;

        if (!players[name]) {
            players[name] = createPlayerResult();
        }

        if (multiMatch) {
            // 複数回ロール:「#1」「#2」…で分割してそれぞれ1回分として集計
            const skill = multiMatch[2];
            raw.split(/#\d+\s*/).slice(1).forEach(function (part) {
                countSingleRoll(players[name], totals, '【' + skill + '】 ' + part.trim());
            });
        } else {
            countSingleRoll(players[name], totals, normalizedRaw);
        }
    }

    return { players: players, totals: totals };
}

// ---------- 描画 ----------

function renderSkillResults(skillResults) {
    let html = '';
    for (const skill in skillResults) {
        html += '<li>【' + escapeHtml(skill) + '】<ul>';
        for (const value of skillResults[skill]) {
            html += '<li>＞ ' + value + '</li>';
        }
        html += '</ul></li>';
    }
    return html ? '<ul>' + html + '</ul>' : '';
}

function renderResultBlock(index, name, result) {
    let html = '<div id="result_' + index + '">';
    html += '<p class="name">🔻 ' + escapeHtml(name) + '</p>';
    html += '<ul>';
    html += '<li><p class="total">総ダイス数: ' + result.totalDiceCount + '回</p></li>';
    html += '<li><p class="critical">決定的成功: ' + result.criticalSuccessCount + '回</p>'
        + renderSkillResults(result.criticalSuccessResults || {}) + '</li>';
    html += '<li><p class="fumble">致命的失敗: ' + result.fumbleCount + '回</p>'
        + renderSkillResults(result.fumbleResults || {}) + '</li>';
    html += '<li><p class="critical">決定的成功率: ' + formatRate(result.criticalSuccessCount, result.totalDiceCount) + '</p></li>';
    html += '<li><p class="fumble">致命的失敗率: ' + formatRate(result.fumbleCount, result.totalDiceCount) + '</p></li>';
    html += '</ul></div>';
    return html;
}

function renderFilterItem(index, name) {
    return '<li><label><input type="checkbox" class="resultCheckbox" checked data-index="' + index + '"> '
        + escapeHtml(name) + '</label></li>';
}

function renderResults(analysis) {
    // 総合結果は最後に表示する(総合結果には技能ごとの内訳は出さない)
    const entries = Object.keys(analysis.players).map(function (name) {
        return { name: name, result: analysis.players[name] };
    });
    entries.push({ name: TOTAL_LABEL, result: analysis.totals });

    document.getElementById('resultContainer').innerHTML = entries.map(function (entry, i) {
        return renderResultBlock(i, entry.name, entry.result);
    }).join('');

    document.getElementById('playerFilter').innerHTML = '<ul>' + entries.map(function (entry, i) {
        return renderFilterItem(i, entry.name);
    }).join('') + '</ul>';

    document.getElementById('copyButton').style.display = 'block';
}

// ---------- 操作 ----------

function readFile(file) {
    const reader = new FileReader();
    reader.onload = function (e) {
        renderResults(analyzeLog(e.target.result));
    };
    reader.readAsText(file);
}

// プレイヤーの結果の表示・非表示を切り替える
function togglePlayerVisibility(checkbox) {
    const playerDiv = document.getElementById('result_' + checkbox.dataset.index);
    if (playerDiv) {
        playerDiv.style.display = checkbox.checked ? 'block' : 'none';
    }
}

// チェックが入っている結果をクリップボードにコピーする
function copyResults() {
    let textToCopy = '';

    document.querySelectorAll('.resultCheckbox:checked').forEach(function (checkbox) {
        const playerDiv = document.getElementById('result_' + checkbox.dataset.index);
        if (!playerDiv) return;

        const playerText = playerDiv.innerText.trim()
            .replace(/(致命的失敗率:.*)/, '\n$1') // 「致命的失敗率」の直前に改行を追加
            .replace(/\n+/g, '\n');               // 不要な改行を削除

        textToCopy += playerText + '\n\n';
    });

    if (textToCopy.trim() === '') {
        alert('チェックが入った結果がありません。');
        return;
    }

    const tempTextarea = document.createElement('textarea');
    tempTextarea.value = textToCopy.trim();
    document.body.appendChild(tempTextarea);
    tempTextarea.select();
    document.execCommand('copy');
    document.body.removeChild(tempTextarea);
    alert('選択した結果がクリップボードにコピーされました！');
}

// ---------- イベント登録 ----------

const dropArea = document.getElementById('dropArea');
const fileInput = document.getElementById('fileToUpload');

dropArea.addEventListener('dragover', function (e) {
    e.preventDefault();
    dropArea.classList.add('dragover');
});

dropArea.addEventListener('dragleave', function (e) {
    e.preventDefault();
    dropArea.classList.remove('dragover');
});

dropArea.addEventListener('drop', function (e) {
    e.preventDefault();
    dropArea.classList.remove('dragover');

    const files = e.dataTransfer.files;
    fileInput.files = files;
    if (files[0]) {
        readFile(files[0]);
    }
});

fileInput.addEventListener('change', function (e) {
    const file = e.target.files[0];
    if (file) {
        readFile(file);
    }
});

document.getElementById('playerFilter').addEventListener('change', function (e) {
    if (e.target.classList.contains('resultCheckbox')) {
        togglePlayerVisibility(e.target);
    }
});

document.getElementById('copyButton').addEventListener('click', copyResults);
