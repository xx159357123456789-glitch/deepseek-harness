#####
# Sensitivity Analysis Engine - R Implementation
# E-value + multi-scenario Cox comparisons
#
# Usage: Rscript r_sensitivity.R < input.json > output.json
#####

suppressPackageStartupMessages({
  library(jsonlite)
  library(base64enc)
  library(survival)
  library(ggplot2)
  library(dplyr)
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

compute_evalue <- function(hr, hr_lower, hr_upper) {
  if (is.null(hr) || is.na(hr)) return(list(e_value_point = NULL, e_value_ci = NULL))

  if (hr > 1) {
    e_point <- hr + sqrt(hr * (hr - 1))
    e_ci <- if (!is.null(hr_lower) && !is.na(hr_lower) && hr_lower > 1) {
      hr_lower + sqrt(hr_lower * (hr_lower - 1))
    } else 1.0
  } else if (hr < 1) {
    hr_inv <- 1 / hr
    e_point <- hr_inv + sqrt(hr_inv * (hr_inv - 1))
    hr_ci_inv <- if (!is.null(hr_upper) && !is.na(hr_upper) && hr_upper < 1) 1 / hr_upper else 1.0
    e_ci <- if (hr_ci_inv > 1) hr_ci_inv + sqrt(hr_ci_inv * (hr_ci_inv - 1)) else 1.0
  } else {
    e_point <- 1.0
    e_ci <- 1.0
  }

  list(e_value_point = round(e_point, 2), e_value_ci = round(e_ci, 2))
}

fit_cox_scenario <- function(df, exposure, covariates, time_col, event_col) {
  model_cols <- unique(c(exposure, covariates, time_col, event_col))
  model_cols <- model_cols[model_cols %in% names(df)]
  df_model <- df[, model_cols, drop = FALSE]
  df_model <- ensure_numeric(df_model, setdiff(model_cols, c(time_col, event_col)))
  df_model[[time_col]] <- as.numeric(df_model[[time_col]])
  df_model[[event_col]] <- as.numeric(df_model[[event_col]])
  df_model <- df_model[complete.cases(df_model), ]

  if (nrow(df_model) < 20 || sum(df_model[[event_col]]) < 5) {
    return(list(hr = NULL, ci_lower = NULL, ci_upper = NULL, p_value = NULL,
                n = nrow(df_model), events = as.integer(sum(df_model[[event_col]]))))
  }

  adj_str <- if (length(covariates) > 0) paste(" +", paste(covariates, collapse = " + ")) else ""
  fml <- as.formula(paste0("Surv(", time_col, ", ", event_col, ") ~ ", exposure, adj_str))

  fit <- tryCatch(coxph(fml, data = df_model), error = function(e) NULL)
  if (is.null(fit)) {
    return(list(hr = NULL, ci_lower = NULL, ci_upper = NULL, p_value = NULL,
                n = nrow(df_model), events = as.integer(sum(df_model[[event_col]]))))
  }

  s <- summary(fit)
  ci <- s$conf.int
  coef_tbl <- s$coefficients
  idx <- which(rownames(ci) == exposure)
  if (length(idx) == 0) idx <- 1

  list(
    hr = round(ci[idx, "exp(coef)"], 3),
    ci_lower = round(ci[idx, "lower .95"], 3),
    ci_upper = round(ci[idx, "upper .95"], 3),
    p_value = round(coef_tbl[idx, "Pr(>|z|)"], 4),
    n = nrow(df_model),
    events = as.integer(sum(df_model[[event_col]]))
  )
}

run_sensitivity <- function(data, exposure, covariates, time_col, event_col, logs) {
  df <- data
  df[[time_col]] <- as.numeric(df[[time_col]])
  df[[event_col]] <- as.numeric(df[[event_col]])
  df[[exposure]] <- as.numeric(df[[exposure]])
  df <- df[!is.na(df[[time_col]]) & df[[time_col]] > 0, ]

  main_result <- fit_cox_scenario(df, exposure, covariates, time_col, event_col)
  logs <- c(logs, list(log_entry("Main Analysis", paste("HR =", main_result$hr))))

  scenarios <- list(list(
    scenario = "Main Analysis",
    description = paste0("Continuous Cox (n=", main_result$n, ")"),
    hr = main_result$hr, ci_lower = main_result$ci_lower,
    ci_upper = main_result$ci_upper, p_value = main_result$p_value,
    n = main_result$n, events = main_result$events
  ))

  e_val <- compute_evalue(main_result$hr, main_result$ci_lower, main_result$ci_upper)
  if (!is.null(e_val$e_value_point)) {
    logs <- c(logs, list(log_entry("E-value",
      paste("E-value =", e_val$e_value_point, "(CI:", e_val$e_value_ci, ")"))))
  }

  median_val <- median(df[[exposure]], na.rm = TRUE)
  df_bin <- df
  df_bin[[paste0(exposure, "_bin")]] <- as.numeric(df[[exposure]] > median_val)
  res_bin <- fit_cox_scenario(df_bin, paste0(exposure, "_bin"),
                               setdiff(covariates, exposure),
                               time_col, event_col)
  scenarios[[length(scenarios) + 1]] <- list(
    scenario = "Binary",
    description = paste0("Binary (cutoff=", round(median_val, 1), ")"),
    hr = res_bin$hr, ci_lower = res_bin$ci_lower,
    ci_upper = res_bin$ci_upper, p_value = res_bin$p_value,
    n = res_bin$n, events = res_bin$events
  )
  logs <- c(logs, list(log_entry("Binary", paste("HR =", res_bin$hr, "cutoff =", round(median_val, 1)))))

  tertile_labels <- tryCatch({
    cut(df[[exposure]], breaks = quantile(df[[exposure]], probs = c(0, 1/3, 2/3, 1), na.rm = TRUE),
        labels = c("T1", "T2", "T3"), include.lowest = TRUE)
  }, error = function(e) NULL)

  if (!is.null(tertile_labels)) {
    df_t3 <- df[tertile_labels == "T3", ]
    df_t1 <- df[tertile_labels == "T1", ]
    df_tert <- rbind(df_t3, df_t1)
    df_tert$tert_group <- rep(c(1, 0), c(nrow(df_t3), nrow(df_t1)))
    res_tert <- fit_cox_scenario(df_tert, "tert_group",
                                  setdiff(covariates, exposure),
                                  time_col, event_col)
    scenarios[[length(scenarios) + 1]] <- list(
      scenario = "Tertile T3 vs T1",
      description = "Highest vs lowest tertile",
      hr = res_tert$hr, ci_lower = res_tert$ci_lower,
      ci_upper = res_tert$ci_upper, p_value = res_tert$p_value,
      n = res_tert$n, events = res_tert$events
    )
    logs <- c(logs, list(log_entry("Tertile", paste("T3vsT1 HR =", res_tert$hr))))
  }

  age_sex <- intersect(c("age", "gender"), names(df))
  if (length(age_sex) > 0) {
    res_pars <- fit_cox_scenario(df, exposure, age_sex, time_col, event_col)
    scenarios[[length(scenarios) + 1]] <- list(
      scenario = "Parsimonious",
      description = "Adjusted: age + gender",
      hr = res_pars$hr, ci_lower = res_pars$ci_lower,
      ci_upper = res_pars$ci_upper, p_value = res_pars$p_value,
      n = res_pars$n, events = res_pars$events
    )
    logs <- c(logs, list(log_entry("Parsimonious", paste("HR =", res_pars$hr))))
  }

  list(e_value = e_val, scenarios = scenarios, log = logs)
}

main <- function() {
  logs <- list()
  logs <- c(logs, list(log_entry("Init", "R Sensitivity Analysis Engine starting...")))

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

  logs <- c(logs, list(log_entry("Init", paste0("exposure=", exposure_col))))

  load_result <- load_patient_data(input_data)
  df <- load_result$df
  logs <- c(logs, load_result$log)

  if (nrow(df) == 0) {
    result <- list(
      e_value = NULL, scenarios = list(),
      log = c(logs, list(log_entry("Error", "No patient data"))),
      error = "Patient data is empty"
    )
    write_stdout_json(result)
    return(invisible(NULL))
  }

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

  sens_result <- run_sensitivity(df, exposure_col, covariates, time_col, event_col, list())
  logs <- c(logs, sens_result$log)

  logs <- c(logs, list(log_entry("Complete", "R Sensitivity analysis completed")))

  result <- list(
    e_value = sens_result$e_value,
    scenarios = sens_result$scenarios,
    log = logs
  )

  write_stdout_json(result)
}

main()
