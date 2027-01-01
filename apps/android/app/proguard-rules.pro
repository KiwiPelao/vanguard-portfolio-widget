# Kotlinx serialization
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.vanguard.portfoliowidget.domain.**$$serializer { *; }
-keepclassmembers class com.vanguard.portfoliowidget.domain.** {
    *** Companion;
}
-keepclasseswithmembers class com.vanguard.portfoliowidget.domain.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.vanguard.portfoliowidget.data.**$$serializer { *; }
-keepclassmembers class com.vanguard.portfoliowidget.data.** {
    *** Companion;
}
-keepclasseswithmembers class com.vanguard.portfoliowidget.data.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# Glance AppWidget & WorkManager
-keep class * extends androidx.glance.appwidget.GlanceAppWidgetReceiver { *; }
-keep class * extends androidx.glance.appwidget.action.ActionCallback { *; }
-keep class androidx.glance.appwidget.GlanceRemoteViewsService { *; }
-keep class com.vanguard.portfoliowidget.widget.** { *; }
-keep class * extends androidx.work.ListenableWorker { *; }

# Google Play Services Auth
-keep class com.google.android.gms.auth.** { *; }
-dontwarn okhttp3.**
-dontwarn okio.**
