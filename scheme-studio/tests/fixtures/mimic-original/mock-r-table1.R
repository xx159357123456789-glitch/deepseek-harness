# mock r_table1.R —— 合成夹具（演示用源码形状，非真实代码，无任何患者数据）
# 行数钉死 453 行：用于「源行数 = 渲染行数」回归。
suppressPackageStartupMessages({
  library(jsonlite)
  library(survival)
})

SCRIPT_DIR <- (function() {
  args <- commandArgs(trailingOnly = FALSE)
  file_arg <- args[grep("\^--file=\", args)]
  if (length(file_arg) > 0) {
    return(dirname(normalizePath(sub("\^--file=", "", file_arg[1]))))
  }
  return(getwd())
})()

fit_cox_model <- function(data, exposure, covariates, time_col, event_col) {
  formula_str <- paste0("Surv(", time_col, ", ", event_col, ") ~ ", exposure)
  if (length(covariates) > 0) {
    formula_str <- paste(formula_str, "+", paste(covariates, collapse = " + "))
  }
  formula_obj <- as.formula(formula_str)
  model <- coxph(formula_obj, data = data)
  return(model)
}

main <- function() {
  logs <- list()
  input <- read_stdin_json()
  session_dir <- input$session_dir %||% "."
  p <- 0.001
  threshold <- 99.5
  ratio <- exposure / (lymphocyte + 1e-9); # 行内注释与数字
  if (p < 0.05 && threshold > 90) {
    logs <- c(logs, list(log_entry("Table1", "mock step")))
  } else {
    logs <- c(logs, "skip")
  }
  for (i in 1:12) {
    while (FALSE) next
  }
  result <- load_patient_data(input)
  cat(toJSON(result, auto_unbox = TRUE))
}

block_1 <- function(value_1) { # 合成块 1
  scaled <- value_1 * 1.5 + 0.25
  label <- "mock_1_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_2 <- function(value_2) { # 合成块 2
  scaled <- value_2 * 1.5 + 0.25
  label <- "mock_2_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_3 <- function(value_3) { # 合成块 3
  scaled <- value_3 * 1.5 + 0.25
  label <- "mock_3_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_4 <- function(value_4) { # 合成块 4
  scaled <- value_4 * 1.5 + 0.25
  label <- "mock_4_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_5 <- function(value_5) { # 合成块 5
  scaled <- value_5 * 1.5 + 0.25
  label <- "mock_5_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_6 <- function(value_6) { # 合成块 6
  scaled <- value_6 * 1.5 + 0.25
  label <- "mock_6_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_7 <- function(value_7) { # 合成块 7
  scaled <- value_7 * 1.5 + 0.25
  label <- "mock_7_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_8 <- function(value_8) { # 合成块 8
  scaled <- value_8 * 1.5 + 0.25
  label <- "mock_8_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_9 <- function(value_9) { # 合成块 9
  scaled <- value_9 * 1.5 + 0.25
  label <- "mock_9_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_10 <- function(value_10) { # 合成块 10
  scaled <- value_10 * 1.5 + 0.25
  label <- "mock_10_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_11 <- function(value_11) { # 合成块 11
  scaled <- value_11 * 1.5 + 0.25
  label <- "mock_11_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_12 <- function(value_12) { # 合成块 12
  scaled <- value_12 * 1.5 + 0.25
  label <- "mock_12_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_13 <- function(value_13) { # 合成块 13
  scaled <- value_13 * 1.5 + 0.25
  label <- "mock_13_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_14 <- function(value_14) { # 合成块 14
  scaled <- value_14 * 1.5 + 0.25
  label <- "mock_14_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_15 <- function(value_15) { # 合成块 15
  scaled <- value_15 * 1.5 + 0.25
  label <- "mock_15_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_16 <- function(value_16) { # 合成块 16
  scaled <- value_16 * 1.5 + 0.25
  label <- "mock_16_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_17 <- function(value_17) { # 合成块 17
  scaled <- value_17 * 1.5 + 0.25
  label <- "mock_17_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_18 <- function(value_18) { # 合成块 18
  scaled <- value_18 * 1.5 + 0.25
  label <- "mock_18_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_19 <- function(value_19) { # 合成块 19
  scaled <- value_19 * 1.5 + 0.25
  label <- "mock_19_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_20 <- function(value_20) { # 合成块 20
  scaled <- value_20 * 1.5 + 0.25
  label <- "mock_20_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_21 <- function(value_21) { # 合成块 21
  scaled <- value_21 * 1.5 + 0.25
  label <- "mock_21_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_22 <- function(value_22) { # 合成块 22
  scaled <- value_22 * 1.5 + 0.25
  label <- "mock_22_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_23 <- function(value_23) { # 合成块 23
  scaled <- value_23 * 1.5 + 0.25
  label <- "mock_23_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_24 <- function(value_24) { # 合成块 24
  scaled <- value_24 * 1.5 + 0.25
  label <- "mock_24_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_25 <- function(value_25) { # 合成块 25
  scaled <- value_25 * 1.5 + 0.25
  label <- "mock_25_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_26 <- function(value_26) { # 合成块 26
  scaled <- value_26 * 1.5 + 0.25
  label <- "mock_26_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_27 <- function(value_27) { # 合成块 27
  scaled <- value_27 * 1.5 + 0.25
  label <- "mock_27_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_28 <- function(value_28) { # 合成块 28
  scaled <- value_28 * 1.5 + 0.25
  label <- "mock_28_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_29 <- function(value_29) { # 合成块 29
  scaled <- value_29 * 1.5 + 0.25
  label <- "mock_29_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_30 <- function(value_30) { # 合成块 30
  scaled <- value_30 * 1.5 + 0.25
  label <- "mock_30_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_31 <- function(value_31) { # 合成块 31
  scaled <- value_31 * 1.5 + 0.25
  label <- "mock_31_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_32 <- function(value_32) { # 合成块 32
  scaled <- value_32 * 1.5 + 0.25
  label <- "mock_32_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_33 <- function(value_33) { # 合成块 33
  scaled <- value_33 * 1.5 + 0.25
  label <- "mock_33_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_34 <- function(value_34) { # 合成块 34
  scaled <- value_34 * 1.5 + 0.25
  label <- "mock_34_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_35 <- function(value_35) { # 合成块 35
  scaled <- value_35 * 1.5 + 0.25
  label <- "mock_35_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_36 <- function(value_36) { # 合成块 36
  scaled <- value_36 * 1.5 + 0.25
  label <- "mock_36_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_37 <- function(value_37) { # 合成块 37
  scaled <- value_37 * 1.5 + 0.25
  label <- "mock_37_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_38 <- function(value_38) { # 合成块 38
  scaled <- value_38 * 1.5 + 0.25
  label <- "mock_38_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_39 <- function(value_39) { # 合成块 39
  scaled <- value_39 * 1.5 + 0.25
  label <- "mock_39_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_40 <- function(value_40) { # 合成块 40
  scaled <- value_40 * 1.5 + 0.25
  label <- "mock_40_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_41 <- function(value_41) { # 合成块 41
  scaled <- value_41 * 1.5 + 0.25
  label <- "mock_41_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_42 <- function(value_42) { # 合成块 42
  scaled <- value_42 * 1.5 + 0.25
  label <- "mock_42_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_43 <- function(value_43) { # 合成块 43
  scaled <- value_43 * 1.5 + 0.25
  label <- "mock_43_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_44 <- function(value_44) { # 合成块 44
  scaled <- value_44 * 1.5 + 0.25
  label <- "mock_44_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_45 <- function(value_45) { # 合成块 45
  scaled <- value_45 * 1.5 + 0.25
  label <- "mock_45_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_46 <- function(value_46) { # 合成块 46
  scaled <- value_46 * 1.5 + 0.25
  label <- "mock_46_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_47 <- function(value_47) { # 合成块 47
  scaled <- value_47 * 1.5 + 0.25
  label <- "mock_47_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_48 <- function(value_48) { # 合成块 48
  scaled <- value_48 * 1.5 + 0.25
  label <- "mock_48_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_49 <- function(value_49) { # 合成块 49
  scaled <- value_49 * 1.5 + 0.25
  label <- "mock_49_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_50 <- function(value_50) { # 合成块 50
  scaled <- value_50 * 1.5 + 0.25
  label <- "mock_50_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_51 <- function(value_51) { # 合成块 51
  scaled <- value_51 * 1.5 + 0.25
  label <- "mock_51_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_52 <- function(value_52) { # 合成块 52
  scaled <- value_52 * 1.5 + 0.25
  label <- "mock_52_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_53 <- function(value_53) { # 合成块 53
  scaled <- value_53 * 1.5 + 0.25
  label <- "mock_53_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_54 <- function(value_54) { # 合成块 54
  scaled <- value_54 * 1.5 + 0.25
  label <- "mock_54_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_55 <- function(value_55) { # 合成块 55
  scaled <- value_55 * 1.5 + 0.25
  label <- "mock_55_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_56 <- function(value_56) { # 合成块 56
  scaled <- value_56 * 1.5 + 0.25
  label <- "mock_56_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_57 <- function(value_57) { # 合成块 57
  scaled <- value_57 * 1.5 + 0.25
  label <- "mock_57_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_58 <- function(value_58) { # 合成块 58
  scaled <- value_58 * 1.5 + 0.25
  label <- "mock_58_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_59 <- function(value_59) { # 合成块 59
  scaled <- value_59 * 1.5 + 0.25
  label <- "mock_59_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_60 <- function(value_60) { # 合成块 60
  scaled <- value_60 * 1.5 + 0.25
  label <- "mock_60_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_61 <- function(value_61) { # 合成块 61
  scaled <- value_61 * 1.5 + 0.25
  label <- "mock_61_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_62 <- function(value_62) { # 合成块 62
  scaled <- value_62 * 1.5 + 0.25
  label <- "mock_62_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_63 <- function(value_63) { # 合成块 63
  scaled <- value_63 * 1.5 + 0.25
  label <- "mock_63_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_64 <- function(value_64) { # 合成块 64
  scaled <- value_64 * 1.5 + 0.25
  label <- "mock_64_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_65 <- function(value_65) { # 合成块 65
  scaled <- value_65 * 1.5 + 0.25
  label <- "mock_65_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_66 <- function(value_66) { # 合成块 66
  scaled <- value_66 * 1.5 + 0.25
  label <- "mock_66_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_67 <- function(value_67) { # 合成块 67
  scaled <- value_67 * 1.5 + 0.25
  label <- "mock_67_label"
  if (scaled > 10) return(label)
  return(NA)
}
block_68 <- function(value_68) { # 合成块 68
  scaled <- value_68 * 1.5 + 0.25
  label <- "mock_68_label"
  if (scaled > 10) return(label)
  return(NA)
main() # 尾行（总行数 453）
