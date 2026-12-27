const { withAndroidManifest, withAppBuildGradle, withDangerousMod, withMainApplication, withStringsXml } = require('@expo/config-plugins')
const fs = require('fs')
const path = require('path')

/**
 * Expo Config Plugin to install native Android Today & Work Tracker Widgets
 */
function withAndroidWidget(config) {
  // 1. Add widget descriptions to strings.xml
  config = withStringsXml(config, (xmlConfig) => {
    const strings = xmlConfig.modResults.resources.string || []
    const todayDescription = strings.find((s) => s.$.name === 'widget_today_description')
    if (todayDescription) {
      todayDescription._ = "Today's task progress, completion count, and next task."
    } else {
      strings.push({
        $: { name: 'widget_today_description' },
        _: "Today's task progress, completion count, and next task.",
      })
    }

    const workDescription = strings.find((s) => s.$.name === 'widget_work_description')
    if (workDescription) {
      workDescription._ = "Live work timer, today's hours, and total weekly hours against your target."
    } else {
      strings.push({
        $: { name: 'widget_work_description' },
        _: "Live work timer, today's hours, and total weekly hours against your target.",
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
        label: 'Today Tasks',
        resource: '@xml/tracker_today_widget_info',
      },
      {
        fqcn: 'com.chinmaypatil.tracker.widget.WorkWidgetProvider',
        shortName: '.widget.WorkWidgetProvider',
        label: 'Work Hours',
        resource: '@xml/tracker_work_widget_info',
        extraAction: 'com.chinmaypatil.tracker.widget.WORK_ACTION',
      },
    ]

    for (const rDef of receivers) {
      const actions = [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }]
      if (rDef.extraAction) {
        actions.push({ $: { 'android:name': rDef.extraAction } })
      }
      const existingReceiver = mainApplication.receiver.find(
        (r) => r.$['android:name'] === rDef.fqcn || r.$['android:name'] === rDef.shortName
      )
      if (existingReceiver) {
        existingReceiver.$['android:label'] = rDef.label
        existingReceiver['intent-filter'] = [{ action: actions }]
      } else {
        mainApplication.receiver.push({
          $: {
            'android:name': rDef.shortName,
            'android:exported': 'true',
            'android:label': rDef.label,
          },
          'intent-filter': [{ action: actions }],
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

  // 3b. Ensure androidx.work:work-runtime is included for widget background sync
  config = withAppBuildGradle(config, (gradleConfig) => {
    const dep = '    implementation("androidx.work:work-runtime:2.9.1")'
    let contents = gradleConfig.modResults.contents
    if (!contents.includes('androidx.work:work-runtime')) {
      contents = contents.replace(
        /dependencies\s*\{/,
        `dependencies {\n${dep}`
      )
    }
    gradleConfig.modResults.contents = contents
    return gradleConfig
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
      for (const file of [
        'tracker_widget_bg.xml',
        'tracker_widget_card_bg.xml',
        'tracker_widget_btn_green.xml',
        'tracker_widget_btn_amber.xml',
        'tracker_widget_btn_red.xml',
        'tracker_widget_refresh_bg.xml',
      ]) {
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
        'WorkWidgetSyncWorker.kt',
        'TrackerWidgetModule.kt',
        'TrackerWidgetPackage.kt',
      ]) {
        fs.copyFileSync(path.join(widgetFilesDir, file), path.join(kotlinPackageDir, file))
      }

      // Ensure R8/ProGuard preserves Room & WorkManager reflection constructors
      const proguardPath = path.join(androidRoot, 'app', 'proguard-rules.pro')
      if (fs.existsSync(proguardPath)) {
        const keepMarker = '# Tracker WorkManager & Room keep rules'
        let proguardContents = fs.readFileSync(proguardPath, 'utf8')
        if (!proguardContents.includes(keepMarker)) {
          proguardContents += `\n${keepMarker}\n-keep class * extends androidx.room.RoomDatabase {\n    <init>();\n}\n-keep class androidx.room.** { *; }\n-keep class androidx.work.** { *; }\n-keep class * extends androidx.work.ListenableWorker {\n    public <init>(android.content.Context, androidx.work.WorkerParameters);\n}\n-keep class com.chinmaypatil.tracker.widget.** { *; }\n`
          fs.writeFileSync(proguardPath, proguardContents, 'utf8')
        }
      }

      return dangerousConfig
    },
  ])

  return config
}

module.exports = withAndroidWidget
