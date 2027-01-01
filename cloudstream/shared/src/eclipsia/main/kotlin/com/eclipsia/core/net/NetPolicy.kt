package com.eclipsia.core.net

import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.CookieJar
import okhttp3.Dispatcher
import okhttp3.Dns
import okhttp3.Headers
import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import java.io.IOException
import java.net.InetAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.SocketAddress
import java.net.URI
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resumeWithException

object NetPolicy {
    private class SafeDns(private val delegate: Dns, private val policy: AddressPolicy) : Dns {
        override fun lookup(hostname: String): List<InetAddress> {
            val all = delegate.lookup(hostname)
            if (all.isEmpty()) throw UnknownHostException(hostname)
            val allowed = all.filter { policy.hostAllowed(hostname, it) }
            if (allowed.isEmpty()) throw IOException("blocked")
            return allowed
        }
    }

    private class HopSource(val url: HttpUrl)

    private class HostAwareProxySelector(private val direct: (String) -> Boolean) : ProxySelector() {
        private val fallback: ProxySelector? = ProxySelector.getDefault()
        private val none = emptyList<Proxy>()

        override fun select(uri: URI?): List<Proxy> {
            val host = uri?.host
            if (host != null && direct(host.lowercase())) return none
            return fallback?.select(uri) ?: none
        }

        override fun connectFailed(uri: URI?, sa: SocketAddress?, ioe: IOException?) {
            fallback?.connectFailed(uri, sa, ioe)
        }
    }

    private val PROTOCOL_HEADERS = setOf("host", "connection", "accept-encoding", "content-length", "transfer-encoding")

    private fun literalGuard(policy: AddressPolicy) = Interceptor { chain ->
        val request = chain.request()
        if (!policy.literalAllowed(request.url.host)) throw IOException("blocked")
        chain.proceed(request)
    }

    private val redirectGuard = Interceptor { chain ->
        val request = chain.request()
        val url = request.url
        val from = request.tag(HopSource::class.java)?.url
        val next = if (from == null) {
            request
        } else {
            if (!RedirectRules.allowed(from, url)) throw IOException("blocked")
            val protocol = Headers.Builder()
            val script = LinkedHashMap<String, String>()
            for (i in 0 until request.headers.size) {
                val name = request.headers.name(i)
                if (name.lowercase() in PROTOCOL_HEADERS) protocol.add(name, request.headers.value(i)) else script[name] = request.headers.value(i)
            }
            val kept = RedirectRules.onHop(from, url, script)
            for ((k, v) in kept) protocol.add(k, v)
            request.newBuilder().headers(protocol.build()).build()
        }
        chain.proceed(next.newBuilder().tag(HopSource::class.java, HopSource(url)).build())
    }

    private val dispatcher: Dispatcher by lazy {
        Dispatcher().apply {
            maxRequests = 96
            maxRequestsPerHost = 10
        }
    }

    fun client(dns: Dns, policy: AddressPolicy, followRedirects: Boolean, direct: (String) -> Boolean = { false }): OkHttpClient =
        ExtraRoots.apply(OkHttpClient.Builder())
            .dispatcher(dispatcher)
            .cookieJar(CookieJar.NO_COOKIES)
            .proxySelector(HostAwareProxySelector(direct))
            .dns(SafeDns(dns, policy))
            .followRedirects(followRedirects)
            .followSslRedirects(followRedirects)
            .addNetworkInterceptor(literalGuard(policy))
            .apply { if (followRedirects) addNetworkInterceptor(redirectGuard) }
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .callTimeout(30, TimeUnit.SECONDS)
            .build()
}

internal suspend fun <T> Call.readWith(block: (Response) -> T): T =
    suspendCancellableCoroutine { cont ->
        cont.invokeOnCancellation { cancel() }
        enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (cont.isActive) cont.resumeWithException(e)
            }

            override fun onResponse(call: Call, response: Response) {
                val outcome = try {
                    Result.success(response.use(block))
                } catch (t: Throwable) {
                    Result.failure(t)
                }
                if (cont.isActive) cont.resumeWith(outcome)
            }
        })
    }
