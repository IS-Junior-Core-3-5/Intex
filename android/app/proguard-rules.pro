# Keep kotlinx.serialization generated serializers.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keep,includedescriptorclasses class org.srca.field.**$$serializer { *; }
-keepclassmembers class org.srca.field.** {
    *** Companion;
}
-keepclasseswithmembers class org.srca.field.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**
