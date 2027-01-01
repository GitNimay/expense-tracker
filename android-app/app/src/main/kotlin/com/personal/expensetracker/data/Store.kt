package com.personal.expensetracker.data

import android.net.Uri
import com.personal.expensetracker.core.*
import com.personal.expensetracker.core.statement.*
import kotlinx.coroutines.flow.StateFlow

/** What src/ui/data.tsx gives the iPhone's screens. The screens see only this; RealStore is the app, DemoStore the pictures. */
data class AppState(
    /** False until the phone's own storage has been read; show nothing but the canvas. */
    val ready: Boolean = false,
    /** Who is signed in, or null. */
    val email: String? = null,
    val snapshot: Snapshot? = null,
    /** Phone only: txnId -> merchant, txnId -> payee key, ids set by hand, accountId -> name, accountId -> last four digits. */
    val merchants: Map<String, String> = emptyMap(),
    val payees: Map<String, String> = emptyMap(),
    val chosen: Set<String> = emptySet(),
    val names: Map<String, String> = emptyMap(),
    val last4: Map<String, String> = emptyMap(),
    val rules: MerchantRules = emptyMap(),
    val error: String? = null,
    val loading: Boolean = false,
    val loadedAt: Long = 0,
    /** Newest first, 'YYYY-MM'. */
    val months: List<String> = emptyList(),
    val month: String = "",
    val earlier: String? = null,
    val later: String? = null,
    val asOf: String = "",
    /** "auto", "light" or "dark". */
    val look: String = "auto",
    val reminderOn: Boolean = false,
    val reminderDenied: Boolean = false,
)

data class Saved(val importId: String, val inserted: Int, val duplicates: Int, val improved: Int)

/** Suspending functions throw UserError, whose message is fit to show as it is. */
class UserError(message: String) : Exception(message)

interface Store {
    val state: StateFlow<AppState>

    /** Returns the recovery code, to be shown once. Passwords are stretched here, off the main thread (about a second). */
    suspend fun signUp(email: String, password: String): String
    suspend fun signIn(email: String, password: String)
    /** Returns the new recovery code. */
    suspend fun resetPassword(email: String, recoveryCode: String, password: String): String
    /** Ends the session and forgets everything on this phone. */
    suspend fun signOut()
    /** Deletes the account and everything in it, on the server and here. */
    suspend fun deleteAccount(password: String)

    suspend fun reload()
    fun setMonth(month: String?)
    fun others(t: StoredTxn, category: Category): List<StoredTxn>
    suspend fun recategorise(t: StoredTxn, category: Category, everywhere: Boolean = false): Int
    /** The password is used once and never kept. */
    suspend fun readStatement(file: Uri, name: String, password: String?): ReadResult
    suspend fun saveImport(request: ImportRequest, rows: List<ParsedTxn>, learned: MerchantRules = emptyMap()): Saved
    suspend fun undoImport(id: String)
    fun rename(accountId: String, name: String)
    fun setLast4(accountId: String, digits: String)
    /** Erases the history, on the server first and then here. The account stays. */
    suspend fun eraseAll()
    /** Erases only what is on this phone, and signs out. */
    suspend fun forget()
    fun setLook(look: String)
    /** Ask for the notification permission first. */
    suspend fun setReminder(on: Boolean)
    /** Everything, as the JSON that the iPhone app exports. */
    fun export(): String
}
