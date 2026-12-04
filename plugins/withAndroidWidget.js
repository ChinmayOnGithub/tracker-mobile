const { withAndroidManifest, withDangerousMod, withMainApplication, withStringsXml } = require('@expo/config-plugins')
const fs = require('fs')
const path = require('path')

/**
 * Expo Config Plugin to install native Android Today & Work Tracker Widgets
 */
function withAndroidWidget(config) {
  // 1. Add widget descriptions to strings.xml
  config = withStringsXml(config, (xmlConfig) => {
    const strings = xmlConfig.modResults.resources.string || []
    if (!strings.some((s) => s.$.name === 'widget_today_description')) {
      strings.push({
        $: { name: 'widget_today_description' },
        _: "Tracker today's task progress and next upcoming activity.",
      })
    }
    if (!strings.some((s) => s.$.name === 'widget_work_description')) {
      strings.push({
        $: { name: 'widget_work_description' },
        _: 'Tracker live work timer, daily hours, and weekly office presence progress.',
      })
    }
    xmlConfig.modResults.resources.string = strings
    return xmlConfig
  })

  // 2. Add Today & Work widget receivers to AndroidManifest.xml
  config = withAndroidManifest(config, (manifestConfig) => {
    const mainApplication = manifestConfig.modResults.manifest.application?.[0]
    if (!mainApplication) return manifestConfig

    mainApplication.receiver = mainApplication.receiver || []

    const receivers = [
      {
        fqcn: 'com.chinmaypatil.tracker.widget.TodayWidgetProvider',
        shortName: '.widget.TodayWidgetProvider',
        label: 'Tracker Today',
        resource: '@xml/tracker_today_widget_info',
      },
      {
        fqcn: 'com.chinmaypatil.tracker.widget.WorkWidgetProvider',
        shortName: '.widget.WorkWidgetProvider',
        label: 'Tracker Work',
        resource: '@xml/tracker_work_widget_info',
      },
    ]

    for (const rDef of receivers) {
      const exists = mainApplication.receiver.some(
        (r) => r.$['android:name'] === rDef.fqcn || r.$['android:name'] === rDef.shortName
      )
      if (!exists) {
        mainApplication.receiver.push({
          $: {
            'android:name': rDef.shortName,
            'android:exported': 'true',
            'android:label': rDef.label,
          },
          'intent-filter': [
            {
              action: [
                {
                  $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' },
                },
              ],
            },
          ],
          'meta-data': [
            {
              $: {
                'android:name': 'android.appwidget.provider',
                'android:resource': rDef.resource,
              },
            },
          ],
        })
      }
    }

    return manifestConfig
  })

  // 3. Register TrackerWidgetPackage in MainApplication
  config = withMainApplication(config, (appConfig) => {
    let contents = appConfig.modResults.contents
    const importStmt = 'import com.chinmaypatil.tracker.widget.TrackerWidgetPackage'
    if (!contents.includes(importStmt)) {
      contents = contents.replace(
        /^(package\s+[^\n]+\n)/,
        `$1${importStmt}\n`
      )
    }
    if (!contents.includes('TrackerWidgetPackage()')) {
      if (contents.includes('packages.apply {')) {
        contents = contents.replace(
          'packages.apply {',
          'packages.apply {\n              add(TrackerWidgetPackage())'
        )
      } else if (contents.includes('return packages')) {
        contents = contents.replace(
          'return packages',
          'packages.add(TrackerWidgetPackage())\n      return packages'
        )
      }
    }
    appConfig.modResults.contents = contents
    return appConfig
  })

  // 4. Copy layout, xml, drawable, and Kotlin files during dangerous mod phase
  config = withDangerousMod(config, [
    'android',
    async (dangerousConfig) => {
      const projectRoot = dangerousConfig.modRequest.projectRoot
      const androidRoot = path.join(projectRoot, 'android')
      if (!fs.existsSync(androidRoot)) {
        return dangerousConfig
      }

      const resDir = path.join(androidRoot, 'app', 'src', 'main', 'res')
      const layoutDir = path.join(resDir, 'layout')
      const xmlDir = path.join(resDir, 'xml')
      const drawableDir = path.join(resDir, 'drawable')
      const widgetFilesDir = path.join(projectRoot, 'plugins', 'widget-files')

      // Ensure target directories exist
      fs.mkdirSync(layoutDir, { recursive: true })
      fs.mkdirSync(xmlDir, { recursive: true })
      fs.mkdirSync(drawableDir, { recursive: true })

      // Copy layout & drawable files
      for (const file of ['tracker_today_widget.xml', 'tracker_work_widget.xml']) {
        fs.copyFileSync(path.join(widgetFilesDir, file), path.join(layoutDir, file))
      }
      for (const file of ['tracker_today_widget_info.xml', 'tracker_work_widget_info.xml']) {
        fs.copyFileSync(path.join(widgetFilesDir, file), path.join(xmlDir, file))
      }
      for (const file of ['tracker_widget_bg.xml', 'tracker_widget_card_bg.xml']) {
        fs.copyFileSync(path.join(widgetFilesDir, file), path.join(drawableDir, file))
      }

      // Copy Kotlin source files to package directory
      const kotlinPackageDir = path.join(
        androidRoot,
        'app',
        'src',
        'main',
        'java',
        'com',
        'chinmaypatil',
        'tracker',
        'widget'
      )
      fs.mkdirSync(kotlinPackageDir, { recursive: true })

      for (const file of [
        'TodayWidgetProvider.kt',
        'WorkWidgetProvider.kt',
        'TrackerWidgetModule.kt',
        'TrackerWidgetPackage.kt',
      ]) {
        fs.copyFileSync(path.join(widgetFilesDir, file), path.join(kotlinPackageDir, file))
      }

      return dangerousConfig
    },
  ])

  return config
}

module.exports = withAndroidWidget
