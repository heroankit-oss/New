package com.eclipsia.core.net

import com.lagradost.cloudstream3.app
import okhttp3.Dns
import okhttp3.HttpUrl
import okhttp3.OkHttpClient

object NetClient {
    const val DEFAULT_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36"

    private fun hostDns(): Dns = app.baseClient.dns

    private class State(
        val policy: AddressPolicy,
        val cleartext: Set<String>,
        direct: (String) -> Boolean,
        dns: Dns,
    ) {
        val plain: OkHttpClient = NetPolicy.client(dns, policy, followRedirects = false, direct = direct)
    }

    @Volatile
    private var state: State? = null

    fun init(
        policy: AddressPolicy = AddressPolicy.Default,
        cleartext: Set<String> = emptySet(),
        directHosts: Set<String> = emptySet(),
        dns: Dns? = null,
    ) {
        state = State(policy, cleartext.map { it.lowercase() }.toSet(), { it in directHosts }, dns ?: hostDns())
    }

    private fun current(): State = checkNotNull(state) { "NetClient.init was not called" }

    fun policy(): AddressPolicy = current().policy

    fun client(): OkHttpClient = current().plain

    fun cleartextAllowed(url: HttpUrl): Boolean = "${url.host.lowercase()}:${url.port}" in current().cleartext
}
