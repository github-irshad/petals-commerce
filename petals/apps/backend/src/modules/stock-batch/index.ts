import { Module } from "@medusajs/framework/utils"
import StockBatchModuleService from "./service"

export const STOCK_BATCH_MODULE = "stock_batch"

export default Module(STOCK_BATCH_MODULE, { service: StockBatchModuleService })
