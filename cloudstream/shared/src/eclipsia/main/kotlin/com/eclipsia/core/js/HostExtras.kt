package com.eclipsia.core.js

fun interface HostExtras {
    fun install(def: (String, (Array<Any?>) -> Any?) -> Unit)
}
