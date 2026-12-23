#####
# Survival Analysis Engine - R Implementation
# Based on 1-Data/3-km&cox/3-km&cox.R
# KM quartile curves + 3-layer Cox models + trend test + forest plot
#
# Usage: Rscript r_survival.R < input.json > output.json
#####

suppressPackageStartupMessages({
  library(jsonlite)
  library(base64enc)
  library(survival)
  library(survminer)
  library(ggplot2)
  library(dplyr)
  library(tidyr)
})

SCRIPT_DIR <- (function() {
  args <- commandArgs(trailingOnly = FALSE)
  file_arg <- args[grep("^--file=", args)]
  if (length(file_arg) > 0) {
    script_path <- sub("^--file=", "", file_arg[1])
    return(dirname(normalizePath(script_path, mustWork = FALSE)))
  }
  d <- tryCatch(dirname(normalizePath(sys.frame(1)$ofile, mustWork = FALSE)), error = function(e) "")
  if (!is.na(d) && nchar(d) > 0 && dir.exists(d)) return(d)
  return(getwd())
})()
source(file.path(SCRIPT_DIR, "r_common.R"))

# fix-targeted（item 43 TDD）：分位重复时 cut 崩溃（原版 bug）——退化分组，统计口径不变
safe_cut_group <- function(x, labels_full = c("Q1", "Q2", "Q3", "Q4")) {
  # fix-targeted（第二轮打回 D3 ⑮②）：暴露列缺失（NULL/全 NA）时明确报错，
  # 不得静默产出 0 行赋值（integer(0) → $<-.data.frame 崩，错误不可读）
  if (is.null(x) || length(x) == 0 || all(is.na(x))) {
    stop("exposure column missing or all-NA: cannot build groups", call. = FALSE)
  }
  q <- unique(quantile(x, probs = c(0, 0.25, 0.5, 0.75, 1), na.rm = TRUE))
  if (length(q) >= 5) return(cut(x, breaks = q, labels = labels_full, include.lowest = TRUE))
  if (length(q) >= 4) return(cut(x, breaks = q, labels = labels_full[1:3], include.lowest = TRUE))
  if (length(q) >= 3) return(cut(x, breaks = q, labels = c("Low", "High"), include.lowest = TRUE))
  return(factor(rep(NA, length(x))))
}

fit_cox_model <- function(data, exposure, covariates, time_col, event_col) {
  formula_str <- paste0("Surv(", time_col, ", ", event_col, ") ~ ", exposure)
  if (length(covariates) > 0) {
    formula_str <- paste(formula_str, "+", paste(covariates, collapse = " + "))
  }
  formula_obj <- as.formula(formula_str)

  model_cols <- unique(c(exposure, covariates, time_col, event_col))
  model_cols <- model_cols[model_cols %in% names(data)]
  df_model <- data[, model_cols, drop = FALSE]
  df_model <- df_model[complete.cases(df_model), ]

  if (nrow(df_model) < 20 || sum(df_model[[event_col]]) < 5) {
    return(list(
      summary = list(), n = nrow(df_model),
      events = as.integer(sum(df_model[[event_col]])),
      log_likelihood = NULL
    ))
  }

  fit <- tryCatch(
    coxph(formula_obj, data = df_model),
    error = function(e) NULL
  )

  if (is.null(fit)) {
    return(list(
      summary = list(), n = nrow(df_model),
      events = as.integer(sum(df_model[[event_col]])),
      log_likelihood = NULL
    ))
  }

  coef_info <- summary(fit)$coefficients
  ci_info <- summary(fit)$conf.int
  ll <- tryCatch(logLik(fit), error = function(e) NULL)

  rows <- list()
  for (i in seq_len(nrow(coef_info))) {
    var_name <- rownames(coef_info)[i]
    rows[[length(rows) + 1]] <- list(
      variable = var_name,
      coef = round(coef_info[i, "coef"], 4),
      hr = round(ci_info[i, "exp(coef)"], 3),
      ci_lower = round(ci_info[i, "lower .95"], 3),
      ci_upper = round(ci_info[i, "upper .95"], 3),
      p_value = round(coef_info[i, "Pr(>|z|)"], 4),
      significant = coef_info[i, "Pr(>|z|)"] < 0.05
    )
  }

  list(
    summary = rows,
    n = nrow(df_model),
    events = as.integer(sum(df_model[[event_col]])),
    log_likelihood = if (!is.null(ll)) round(as.numeric(ll), 2) else NULL
  )
}

run_km_quartile <- function(data, exposure, time_col, event_col, logs) {
  df_km <- data[, c(time_col, event_col, exposure)]
  df_km <- df_km[complete.cases(df_km), ]
  df_km[[exposure]] <- as.numeric(df_km[[exposure]])
  df_km[[time_col]] <- as.numeric(df_km[[time_col]])
  df_km[[event_col]] <- as.numeric(df_km[[event_col]])

  if (nrow(df_km) < 40) {
    logs <- c(logs, list(log_entry("KM Analysis", paste("Too few samples:", nrow(df_km)))))
    return(list(logrank_p = NULL, plot_base64 = NULL, log = logs))
  }

  # fix-targeted（第二轮打回 D3）：裸 cut(breaks=quantile) 在分位重复时崩溃
  # （真实 652 人 SIRI 四分位有并列 → 'breaks' are not unique → 整个分析 500）。
  # 改用 safe_cut_group：分位重复时退化分组（Q3→Q2→Low/High），统计口径不变。
  df_km$Group <- safe_cut_group(df_km[[exposure]], c("Q1", "Q2", "Q3", "Q4"))
  df_km <- df_km[!is.na(df_km$Group), ]

  n_groups <- length(unique(df_km$Group))
  if (n_groups < 2) {
    logs <- c(logs, list(log_entry("KM Analysis", "Not enough groups for KM")))
    return(list(logrank_p = NULL, plot_base64 = NULL, log = logs))
  }

  surv_obj <- Surv(time = df_km[[time_col]], event = df_km[[event_col]])
  fit_km <- survfit(surv_obj ~ Group, data = df_km)

  lr <- tryCatch({
    survdiff(surv_obj ~ Group, data = df_km)
  }, error = function(e) NULL)

  logrank_p <- NULL
  if (!is.null(lr)) {
    chi <- lr$chisq
    df_lr <- length(lr$n) - 1
    logrank_p <- round(1 - pchisq(chi, df_lr), 4)
  }

  logs <- c(logs, list(log_entry("KM Analysis",
    paste("Quartile groups, log-rank p =", logrank_p))))

  p <- tryCatch({
    ggsurvplot(
      fit_km,
      data = df_km,
      pval = TRUE,
      pval.method = FALSE,
      risk.table = TRUE,
      palette = c("#f85f73", "#0072B2", "#ffc300", "#d6c8ff"),
      conf.int = FALSE,
      xlab = "Time (days)",
      ylab = "Survival Probability",
      title = paste0("Kaplan-Meier: ", exposure, " Quartiles"),
      legend.title = paste0(exposure, " Group"),
      legend.labs = c("Q1", "Q2", "Q3", "Q4")[1:n_groups],
      ggtheme = theme_survminer() + theme(plot.title = element_text(hjust = 0.5))
    )
  }, error = function(e) NULL)

  plot_b64 <- NULL
  if (!is.null(p)) {
    full_plot <- tryCatch({
      p$plot / p$table + patchwork::plot_layout(heights = c(3, 1))
    }, error = function(e) p$plot)
    plot_b64 <- tryCatch(
      ggplot_to_base64(full_plot, width = 21, height = 17, units = "cm", dpi = 150),
      error = function(e) NULL
    )
  }

  list(logrank_p = logrank_p, plot_base64 = plot_b64, log = logs)
}

run_cox_models <- function(data, exposure, covariates, time_col, event_col, logs) {
  model_cols <- unique(c(exposure, covariates, time_col, event_col))
  model_cols <- model_cols[model_cols %in% names(data)]
  df <- data[, model_cols, drop = FALSE]
  df <- ensure_numeric(df, setdiff(model_cols, c(time_col, event_col)))

  df[[time_col]] <- as.numeric(df[[time_col]])
  df[[event_col]] <- as.numeric(df[[event_col]])
  df <- df[!is.na(df[[time_col]]) & df[[time_col]] > 0, ]

  winsor_vars <- intersect(c(exposure), names(df))
  df <- p99_winsorize(df, winsor_vars)

  logs <- c(logs, list(log_entry("Cox Analysis", paste("Samples:", nrow(df), "Events:", sum(df[[event_col]])))))

  logs <- c(logs, list(log_entry("Cox Model 1", "Crude (unadjusted)")))
  model1 <- fit_cox_model(df, exposure, c(), time_col, event_col)

  age_sex <- intersect(c("age", "gender"), names(df))
  logs <- c(logs, list(log_entry("Cox Model 2", paste("Adjusted:", paste(age_sex, collapse = ", ")))))
  model2 <- fit_cox_model(df, exposure, age_sex, time_col, event_col)

  all_adj <- setdiff(names(df), c(time_col, event_col, exposure))
  all_adj <- all_adj[sapply(all_adj, function(c) sum(!is.na(df[[c]])) > 0)]
  logs <- c(logs, list(log_entry("Cox Model 3", paste("Fully adjusted:", paste(all_adj, collapse = ", ")))))
  model3 <- fit_cox_model(df, exposure, all_adj, time_col, event_col)

  ph_results <- list()
  ph_fit <- tryCatch({
    ph_formula <- as.formula(paste0("Surv(", time_col, ", ", event_col, ") ~ ",
                                     paste(setdiff(names(df), c(time_col, event_col)), collapse = " + ")))
    coxph(ph_formula, data = df)
  }, error = function(e) NULL)

  if (!is.null(ph_fit)) {
    ph_test <- tryCatch(cox.zph(ph_fit), error = function(e) NULL)
    if (!is.null(ph_test)) {
      tbl <- ph_test$table
      for (i in seq_len(nrow(tbl))) {
        ph_p <- tbl[i, "p"]
        ph_results[[length(ph_results) + 1]] <- list(
          variable = rownames(tbl)[i],
          p_value = round(ph_p, 4),
          passed = ph_p >= 0.05
        )
        status <- if (ph_p < 0.05) "[!] Violation" else "[OK] Passed"
        logs <- c(logs, list(log_entry("PH Test", paste(rownames(tbl)[i], "p =", round(ph_p, 4), status))))
      }
    }
  }

  df$Group <- safe_cut_group(df[[exposure]])
  df$Trend <- as.numeric(df$Group)

  logs <- c(logs, list(log_entry("Cox Quartile", "Q1-Q4 group model")))
  model_q1 <- fit_cox_model(df, "Group", c(), time_col, event_col)
  model_q2 <- fit_cox_model(df, "Group", age_sex, time_col, event_col)

  logs <- c(logs, list(log_entry("Cox Trend", "Trend test")))
  model_t1 <- fit_cox_model(df, "Trend", c(), time_col, event_col)
  model_t2 <- fit_cox_model(df, "Trend", all_adj, time_col, event_col)

  list(
    models = list(
      model1 = model1,
      model2 = model2,
      model3 = model3,
      quartile_model1 = model_q1,
      quartile_model2 = model_q2,
      trend_model1 = model_t1,
      trend_model2 = model_t2
    ),
    ph_test = ph_results,
    log = logs
  )
}

build_forest_plot <- function(data, exposure, covariates, time_col, event_col, logs) {
  model_cols <- unique(c(exposure, covariates, time_col, event_col))
  model_cols <- model_cols[model_cols %in% names(data)]
  df <- data[, model_cols, drop = FALSE]
  df <- ensure_numeric(df, setdiff(model_cols, c(time_col, event_col)))
  df[[time_col]] <- as.numeric(df[[time_col]])
  df[[event_col]] <- as.numeric(df[[event_col]])
  df <- df[!is.na(df[[time_col]]) & df[[time_col]] > 0, ]

  df$Group <- safe_cut_group(df[[exposure]])
  df$Trend <- as.numeric(df$Group)

  tidy_cox <- function(formula_str, label, data) {
    fit <- tryCatch(coxph(as.formula(formula_str), data = data), error = function(e) NULL)
    if (is.null(fit)) return(data.frame())
    s <- summary(fit)
    ci <- s$conf.int
    coef_tbl <- s$coefficients
    rows <- list()
    for (i in seq_len(nrow(coef_tbl))) {
      var_name <- rownames(coef_tbl)[i]
      rows[[length(rows) + 1]] <- data.frame(
        variables = var_name,
        HR = ci[i, "exp(coef)"],
        conf.low = ci[i, "lower .95"],
        conf.high = ci[i, "upper .95"],
        p.value = coef_tbl[i, "Pr(>|z|)"],
        model = label,
        stringsAsFactors = FALSE
      )
    }
    do.call(rbind, rows)
  }

  all_adj <- setdiff(names(df), c(time_col, event_col, exposure, "Group", "Trend"))

  tbl_all <- bind_rows(
    tidy_cox(paste0("Surv(", time_col, ", ", event_col, ") ~ ", exposure), "Model 1", df),
    tidy_cox(paste0("Surv(", time_col, ", ", event_col, ") ~ ", exposure, " + ",
                    paste(all_adj, collapse = " + ")), "Model 2", df),
    tidy_cox(paste0("Surv(", time_col, ", ", event_col, ") ~ Group"), "Model 1", df),
    tidy_cox(paste0("Surv(", time_col, ", ", event_col, ") ~ Group + ",
                    paste(all_adj, collapse = " + ")), "Model 2", df),
    tidy_cox(paste0("Surv(", time_col, ", ", event_col, ") ~ Trend"), "Model 1", df),
    tidy_cox(paste0("Surv(", time_col, ", ", event_col, ") ~ Trend + ",
                    paste(all_adj, collapse = " + ")), "Model 2", df)
  )

  if (nrow(tbl_all) == 0) {
    logs <- c(logs, list(log_entry("Forest Plot", "No data for forest plot")))
    return(list(plot_base64 = NULL, log = logs))
  }

  tbl_all <- tbl_all %>%
    mutate(
      p.sig = factor(ifelse(p.value < 0.05, "< 0.05", ">= 0.05"),
                     levels = c("< 0.05", ">= 0.05")),
      model = factor(model, levels = c("Model 1", "Model 2"))
    )

  tbl_expose <- tbl_all %>%
    filter(grepl(exposure, variables, ignore.case = TRUE) |
             grepl("Group|Trend", variables))

  if (nrow(tbl_expose) == 0) {
    tbl_expose <- tbl_all
  }

  p2 <- ggplot(tbl_expose, aes(x = HR, y = reorder(variables, HR),
                                fill = p.sig, colour = model)) +
    geom_vline(xintercept = 1, linetype = "dashed", colour = "grey50", linewidth = 0.5) +
    geom_errorbarh(aes(xmin = conf.low, xmax = conf.high),
                   height = 0.1, linewidth = 0.5,
                   position = position_dodge(width = 0.3)) +
    geom_point(size = 3, shape = 21, position = position_dodge(width = 0.3)) +
    scale_colour_manual(
      values = c("Model 1" = "#ffc300", "Model 2" = "#75aadb"),
      name = "Model",
      guide = guide_legend(override.aes = list(size = 1))
    ) +
    scale_fill_manual(
      values = c("< 0.05" = "red", ">= 0.05" = "grey50"),
      name = "P value"
    ) +
    theme_bw() +
    theme(
      axis.text = element_text(colour = "black", size = 6),
      axis.title.x = element_text(colour = "black", size = 8),
      legend.title = element_text(size = 6),
      plot.title = element_text(size = 8)
    ) +
    labs(title = "Model 1 vs Model 2", y = NULL) +
    guides(colour = guide_legend(order = 1), fill = guide_legend(order = 2))

  plot_b64 <- tryCatch(
    ggplot_to_base64(p2, width = 17, height = 12, units = "cm", dpi = 300),
    error = function(e) NULL
  )

  logs <- c(logs, list(log_entry("Forest Plot", paste("Generated with", nrow(tbl_expose), "points"))))
  list(plot_base64 = plot_b64, log = logs)
}

main <- function() {
  logs <- list()
  logs <- c(logs, list(log_entry("Init", "R Survival Analysis Engine starting...")))

  tryCatch({
    input_data <- read_stdin_json()
  }, error = function(e) {
    write_stdout_json(output_error("Failed to read input JSON", list()))
    quit(save = "no", status = 1)
  })

  exposure_col <- if (!is.null(input_data$exposure_col)) input_data$exposure_col else "siri"
  covariates <- if (!is.null(input_data$covariates)) input_data$covariates else c("age", "gender")
  time_col <- if (!is.null(input_data$time_col)) input_data$time_col else "los_hospital"
  event_col <- if (!is.null(input_data$event_col)) input_data$event_col else "hospital_expire_flag"

  logs <- c(logs, list(log_entry("Init", paste0(
    "exposure=", exposure_col, ", covariates=", paste(covariates, collapse = ","),
    ", time=", time_col, ", event=", event_col
  ))))

  load_result <- load_patient_data(input_data)
  df <- load_result$df
  logs <- c(logs, load_result$log)

  if (nrow(df) == 0) {
    result <- list(
      cox = NULL, km = NULL,
      log = c(logs, list(log_entry("Error", "No patient data available"))),
      error = "Patient data is empty"
    )
    write_stdout_json(result)
    return(invisible(NULL))
  }

  logs <- c(logs, list(log_entry("Data", paste("Loaded", nrow(df), "patients"))))

  mapped <- map_columns(df, exposure_col, covariates, time_col, event_col, logs)
  df <- mapped$df
  time_col <- mapped$time_col
  event_col <- mapped$event_col
  exposure_col <- mapped$exposure_col
  covariates <- mapped$covariates
  logs <- mapped$logs

  compound_result <- compute_compound_exposure(df, exposure_col, logs)
  df <- compound_result$df
  exposure_col <- compound_result$exposure_col
  logs <- compound_result$logs

  cox_result <- run_cox_models(df, exposure_col, covariates, time_col, event_col, list())
  logs <- c(logs, cox_result$log)

  km_result <- run_km_quartile(df, exposure_col, time_col, event_col, list())
  logs <- c(logs, km_result$log)

  forest_result <- build_forest_plot(df, exposure_col, covariates, time_col, event_col, list())
  logs <- c(logs, forest_result$log)

  logs <- c(logs, list(log_entry("Complete", "R Survival analysis completed")))

  result <- list(
    cox = list(
      models = cox_result$models,
      imputation = list(method = "R-survival-native"),
      n_after_impute = nrow(df),
      ph_test = cox_result$ph_test
    ),
    km = list(
      logrank_p = km_result$logrank_p,
      plot_base64 = km_result$plot_base64
    ),
    forest_plot = forest_result$plot_base64,
    log = logs
  )

  write_stdout_json(result)
}

main()
