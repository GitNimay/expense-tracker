// src/statement/types.ts in Kotlin. All but the Txn stays on the phone and is never uploaded.
package com.personal.expensetracker.core.statement

import com.personal.expensetracker.core.Category
import com.personal.expensetracker.core.Txn

/** One word from a PDF page. Origin is top-left, units are points. */
data class PdfWord(val text: String, val page: Int, val x: Double, val y: Double, val w: Double, val h: Double)

sealed interface PdfResult {
    data class Ok(val words: List<PdfWord>) : PdfResult
    data object NeedsPassword : PdfResult
    data object WrongPassword : PdfResult
    data object Unreadable : PdfResult
}

/** `merchant` is already redacted. `payee`: salted key of a payee without a name. `chosen`: picked by hand while reviewing. */
data class ParsedTxn(val txn: Txn, val merchant: String, val payee: String? = null, val chosen: Boolean = false)

/** `kind`: gap, unread, totals or no-balance (see types.ts). */
data class Issue(val kind: String, val date: String?, val amountPaise: Long?)
data class StatementCheck(val openingPaise: Long?, val closingPaise: Long?, val differencePaise: Long?, val issues: List<Issue>)
data class ParsedStatement(
    val bank: String, val last4: String?, val periodStart: String, val periodEnd: String,
    val reconciled: Boolean, val check: StatementCheck, val txns: List<ParsedTxn>,
)
sealed interface ReadResult {
    data class Ok(val statement: ParsedStatement) : ReadResult
    data object NeedsPassword : ReadResult
    data object WrongPassword : ReadResult
    /** `reason` is safe to show; never contains statement text. */
    data class Unsupported(val reason: String) : ReadResult
}
/** Learned corrections: merchant name, or key of a payee -> category. */
typealias MerchantRules = Map<String, Category>
