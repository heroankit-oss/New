package com.eclipsia.core

class Memo<T : Any>(
    private val failureTtlNanos: Long = 30_000_000_000L,
    private val clock: () -> Long = System::nanoTime,
    private val load: () -> T?,
) {
    @Volatile
    private var value: T? = null

    @Volatile
    private var failedAt = 0L

    @Volatile
    private var failed = false

    fun get(): T? {
        value?.let { return it }
        if (failed && clock() - failedAt < failureTtlNanos) return null
        return synchronized(this) {
            value ?: run {
                if (failed && clock() - failedAt < failureTtlNanos) return@run null
                val loaded = load()
                if (loaded != null) {
                    value = loaded
                    failed = false
                } else {
                    failedAt = clock()
                    failed = true
                }
                loaded
            }
        }
    }
}
