// src/contract.ts in Kotlin: everything that may leave the phone. Same names, same JSON.
package com.personal.expensetracker.core

import kotlinx.serialization.Serializable

/** In the order they are offered. Stored data uses these names, so one may be added but never renamed or removed. */
val CATEGORIES = listOf(
    "Food", "Groceries", "Shopping", "Home", "Rent", "Bills", "Subscriptions", "Travel", "Fuel", "Healthcare", "Personal care",
    "Education", "Entertainment", "Gifts", "People", "Insurance", "Loans", "Taxes", "Charges", "Cash",
    "Investments", "Card bills", "Transfers", "Income", "Other",
)
val BANKS = listOf("HDFC", "ICICI", "SBI", "Axis", "Kotak", "Other")

/** Money received, set aside or moved. Never counted as spending; flowOf() says which. */
val NON_SPENDING = listOf("Investments", "Card bills", "Transfers", "Income")

/** One of CATEGORIES. */
typealias Category = String

@Serializable data class Account(val id: String, val bank: String)
/** `direction` is "debit" or "credit". */
@Serializable data class Txn(val date: String, val amountPaise: Long, val direction: String, val category: Category, val seq: Int)
@Serializable data class StoredTxn(
    val id: String, val accountId: String, val date: String, val amountPaise: Long, val direction: String, val category: Category, val seq: Int,
)
@Serializable data class ImportRecord(
    val id: String, val accountId: String, val periodStart: String, val periodEnd: String,
    val reconciled: Boolean, val importedAt: String, val txnCount: Int,
)
@Serializable data class Snapshot(val accounts: List<Account>, val imports: List<ImportRecord>, val txns: List<StoredTxn>)
@Serializable data class ImportRequest(
    val account: Account, val periodStart: String, val periodEnd: String, val reconciled: Boolean, val txns: List<Txn>,
)
@Serializable data class ImportResult(val importId: String, val inserted: Int, val duplicates: Int)
@Serializable data class CategoryChange(val id: String, val category: Category)

fun txnId(accountId: String, t: Txn) = "$accountId|${t.date}|${t.amountPaise}|${t.direction}|${t.seq}"
