package com.soryn.core

import com.soryn.core.js.HostExtras
import com.soryn.core.net.NoTmdb
import com.soryn.core.net.TmdbHook

object VariantHooks {
    val tmdb: TmdbHook = NoTmdb
    val extras: HostExtras = HostExtras { }
}
