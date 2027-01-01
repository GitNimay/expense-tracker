// Plain Kotlin, no Android: statements, categories, analytics and the API's shapes. Tests run on any PC in seconds.
plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}
kotlin { jvmToolchain(17) }
dependencies {
    implementation(libs.serialization.json)
    testImplementation(libs.kotlin.test)
}
tasks.test {
    useJUnitPlatform()
    // The same invented statements and expected results as the iPhone app's tests.
    inputs.dir(rootDir.resolve("../tests/fixtures"))
    systemProperty("fixtures", rootDir.resolve("../tests/fixtures").path)
}
