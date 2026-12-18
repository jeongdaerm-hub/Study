// @ts-check
/**
 * 홈 화면 위젯 (안드로이드): [🍚 밥 줬음] [💧 물 줬음] [💩 배변 정상] 버튼 3개
 *  - 버튼을 누르면 앱을 'daro://quick/<종류>' 로 엶 → 앱(웹 화면)이 지금 시각으로 바로 기록하고 '되돌리기'를 보여 줌
 *  - 기록은 폰의 앱 데이터에 있어서, 위젯이 앱을 열지 않고 직접 저장하지는 않음
 *  - 다른 앱이 아닌 우리 앱 화면만 콕 집어 여는 인텐트 (주소 형식 등록 없음)
 *  - 네이티브 코드라 바뀌면 새 APK 설치가 필요
 */
const fs = require('fs');
const path = require('path');

/** @param {string} s */
const xmlText = (s) =>
  s.replace(/\\/g, '\\\\').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, "\\'").replace(/\n/g, '\\n');

const BUTTONS = [
  { id: 'daro_quick_meal', kind: 'meal', text: '🍚\n밥 줬음' },
  { id: 'daro_quick_water', kind: 'water', text: '💧\n물 줬음' },
  { id: 'daro_quick_poop', kind: 'poop', text: '💩\n배변 정상' },
];

/** @param {string} pkg */
function kotlinSource(pkg) {
  const lines = BUTTONS.map(
    (b, i) => `      views.setOnClickPendingIntent(R.id.${b.id}, open(context, "${b.kind}", ${i + 1}))`,
  ).join('\n');
  return `package ${pkg}

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews

/** 다로 홈 화면 위젯: 버튼을 누르면 앱을 열어 바로 기록 (@daro/app-config quickWidget 이 만든 파일) */
class DaroQuickWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    for (id in ids) {
      val views = RemoteViews(context.packageName, R.layout.daro_quick_widget)
      views.setOnClickPendingIntent(R.id.daro_quick_title, open(context, null, 0))
${lines}
      manager.updateAppWidget(id, views)
    }
  }

  private fun open(context: Context, kind: String?, code: Int): PendingIntent {
    val intent = Intent(context, MainActivity::class.java).apply {
      if (kind != null) {
        action = Intent.ACTION_VIEW
        data = Uri.parse("daro://quick/" + kind)
      } else {
        action = Intent.ACTION_MAIN
        addCategory(Intent.CATEGORY_LAUNCHER)
      }
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }
}
`;
}

/** @param {string} title @param {string} color */
function layoutXml(title, color) {
  const btn = (/** @type {{id:string,text:string}} */ b) => `    <TextView
        android:id="@+id/${b.id}"
        android:layout_width="0dp"
        android:layout_height="match_parent"
        android:layout_weight="1"
        android:layout_margin="3dp"
        android:background="@drawable/daro_quick_widget_button"
        android:gravity="center"
        android:text="${xmlText(b.text)}"
        android:textColor="#3A2A1A"
        android:textSize="13sp"
        android:textStyle="bold" />`;
  return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/daro_quick_root"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="@drawable/daro_quick_widget_bg"
    android:orientation="vertical"
    android:padding="6dp">
    <TextView
        android:id="@+id/daro_quick_title"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:paddingStart="6dp"
        android:paddingBottom="2dp"
        android:text="${xmlText(title)}"
        android:textColor="${color}"
        android:textSize="12sp"
        android:textStyle="bold" />
    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_weight="1"
        android:orientation="horizontal">
${BUTTONS.map(btn).join('\n')}
    </LinearLayout>
</LinearLayout>
`;
}

const BG_XML = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#F2FFFFFF" />
    <corners android:radius="18dp" />
</shape>
`;

/** @param {string} color */
const buttonXml = (color) => `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#FFF4E5" />
    <stroke android:width="1dp" android:color="${color}" />
    <corners android:radius="14dp" />
</shape>
`;

const infoXml = () => `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:description="@string/daro_quick_widget_label"
    android:initialLayout="@layout/daro_quick_widget"
    android:previewLayout="@layout/daro_quick_widget"
    android:minWidth="250dp"
    android:minHeight="80dp"
    android:minResizeWidth="180dp"
    android:minResizeHeight="60dp"
    android:targetCellWidth="4"
    android:targetCellHeight="1"
    android:resizeMode="horizontal|vertical"
    android:updatePeriodMillis="0"
    android:widgetCategory="home_screen" />
`;

/** strings.xml 에 위젯 이름 추가 (이미 있으면 바꿈) @param {string} xml @param {string} label */
function withLabel(xml, label) {
  const line = `    <string name="daro_quick_widget_label">${xmlText(label)}</string>`;
  if (xml.includes('name="daro_quick_widget_label"')) return xml.replace(/ *<string name="daro_quick_widget_label">[^<]*<\/string>/, line);
  return xml.replace('</resources>', `${line}\n</resources>`);
}

/**
 * @param {any} config
 * @param {{ title?: string; label?: string; color?: string }} [props]
 */
function withQuickWidget(config, props = {}) {
  const { withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins');
  const pkg = config.android?.package;
  if (!pkg || !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg)) throw new Error(`quickWidget: 안드로이드 패키지 이름이 올바르지 않아요 (${pkg})`);
  const title = props.title || `${config.name} 바로 기록`;
  const label = props.label || `${config.name} 원탭 기록`;
  const color = /^#[0-9A-Fa-f]{6}$/.test(props.color || '') ? props.color : '#FF8A00';

  config = withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.receiver = (app.receiver || []).filter((r) => r.$?.['android:name'] !== '.DaroQuickWidget');
    app.receiver.push({
      $: { 'android:name': '.DaroQuickWidget', 'android:exported': 'false', 'android:label': '@string/daro_quick_widget_label' },
      'intent-filter': [{ action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }] }],
      'meta-data': [{ $: { 'android:name': 'android.appwidget.provider', 'android:resource': '@xml/daro_quick_widget_info' } }],
    });
    return c;
  });

  config = withDangerousMod(config, [
    'android',
    async (c) => {
      const root = c.modRequest.platformProjectRoot;
      const main = path.join(root, 'app', 'src', 'main');
      const write = (/** @type {string} */ rel, /** @type {string} */ text) => {
        const file = path.join(main, rel);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
      };
      write(path.join('java', ...pkg.split('.'), 'DaroQuickWidget.kt'), kotlinSource(pkg));
      write(path.join('res', 'layout', 'daro_quick_widget.xml'), layoutXml(title, color));
      write(path.join('res', 'drawable', 'daro_quick_widget_bg.xml'), BG_XML);
      write(path.join('res', 'drawable', 'daro_quick_widget_button.xml'), buttonXml(color));
      write(path.join('res', 'xml', 'daro_quick_widget_info.xml'), infoXml());
      const strings = path.join(main, 'res', 'values', 'strings.xml');
      let xml = '<resources>\n</resources>\n';
      try {
        xml = fs.readFileSync(strings, 'utf8');
      } catch (e) {
        if (/** @type {any} */ (e).code !== 'ENOENT') throw e;
      }
      fs.writeFileSync(strings, withLabel(xml, label));
      return c;
    },
  ]);
  return config;
}

module.exports = { withQuickWidget, kotlinSource, layoutXml, withLabel, BUTTONS };
