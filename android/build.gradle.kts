// Top-level build file. Versions are pinned to what the INTEX machine/toolchain supports
// (Gradle 8.9, JDK 17, Android SDK 34). Bump them together, not one at a time.
plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
    id("org.jetbrains.kotlin.plugin.serialization") version "1.9.24" apply false
    id("com.google.devtools.ksp") version "1.9.24-1.0.20" apply false
}
