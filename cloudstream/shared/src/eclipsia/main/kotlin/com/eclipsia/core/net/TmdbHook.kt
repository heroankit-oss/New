package com.eclipsia.core.net

import okhttp3.HttpUrl

class HopRequest(val url: HttpUrl, val headers: Map<String, String>)

interface TmdbHook {
    fun isApi(url: HttpUrl): Boolean
    fun stripKey(url: HttpUrl): HttpUrl
    fun apply(url: HttpUrl, headers: Map<String, String>): HopRequest?
    fun enabled(): Boolean
}

object NoTmdb : TmdbHook {
    override fun isApi(url: HttpUrl): Boolean = false
    override fun stripKey(url: HttpUrl): HttpUrl = url
    override fun apply(url: HttpUrl, headers: Map<String, String>): HopRequest? = HopRequest(url, headers)
    override fun enabled(): Boolean = false
}
