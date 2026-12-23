#####
# RCS Analysis Engine - R Implementation
# Based on 1-Data/5-rcs/5-cox-rcs.R
# rms package RCS + Wald nonlinearity test + HR curves
#
# Usage: Rscript r_rcs.R < input.json > output.json
#####

suppressPackageStartupMessages({
  library(jsonlite)
  library(base64enc)
  library(rms)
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

run_rcs_analysis <- function(data, exposure, covariates, time_col, event_col, logs) {
  model_cols <- unique(c(exposure, covariates, time_col, event_col))
  model_cols <- model_cols[model_cols %in% names(data)]
  df <- data[, model_cols, drop = FALSE]
  df <- ensure_numeric(df, setdiff(model_cols, c(time_col, event_col)))
  df[[time_col]] <- as.numeric(df[[time_col]])
  df[[event_col]] <- as.numeric(df[[event_col]])
  df <- df[!is.na(df[[time_col]]) & df[[time_col]] > 0, ]
  df <- df[!is.na(df[[exposure]]), ]
  df <- p99_winsorize(df, exposure)
  df <- df[complete.cases(df), ]

  if (nrow(df) < 30) {
    logs <- c(logs, list(log_entry("RCS", paste("Too few complete cases:", nrow(df)))))
    return(list(rcs = NULL, log = logs))
  }

  logs <- c(logs, list(log_entry("RCS", paste("Samples:", nrow(df), "Events:", sum(df[[event_col]])))))

  dd <- tryCatch(datadist(df), error = function(e) NULL)
  if (is.null(dd)) {
    logs <- c(logs, list(log_entry("RCS", "datadist failed")))
    return(list(rcs = NULL, log = logs))
  }
  assign("dd", dd, envir = .GlobalEnv)
  options(datadist = "dd")

  n_unique <- length(unique(df[[exposure]]))
  n_knots <- min(4, max(3, ceiling(n_unique / 10)))

  fit1 <- tryCatch({
    suppressWarnings(cph(as.formula(paste0("Surv(", time_col, ", ", event_col, ") ~ rcs(", exposure, ", ", n_knots, ")")),
        data = df, x = TRUE, y = TRUE, surv = TRUE))
  }, error = function(e) {
    logs <<- c(logs, list(log_entry("RCS Model 1", paste("Error:", e$message))))
    NULL
  })

  covar_str <- paste(covariates[covariates %in% names(df)], collapse = " + ")
  fit2 <- NULL
  if (nchar(covar_str) > 0) {
    fit2 <- tryCatch({
      fml <- as.formula(paste0("Surv(", time_col, ", ", event_col, ") ~ rcs(", exposure, ", ", n_knots, ") + ", covar_str))
      suppressWarnings(cph(fml, data = df, x = TRUE, y = TRUE, surv = TRUE))
    }, error = function(e) {
      logs <<- c(logs, list(log_entry("RCS Model 2", paste("Error:", e$message))))
      NULL
    })
  }

  results <- list(
    model1 = NULL,
    model2 = NULL,
    plot_base64 = NULL,
    knots = n_knots
  )

  process_model <- function(fit, model_label) {
    tryCatch({
      if (is.null(fit)) return(NULL)

    an <- tryCatch({
      anova_df <- as.data.frame(anova(fit))
      anova_df$P.sig <- sapply(anova_df$`P`, function(p) {
        if (is.na(p)) NA_character_
        else if (p < 0.001) "P < 0.001"
        else if (p < 0.01) "P < 0.01"
        else if (p < 0.05) "P < 0.05"
        else "P >= 0.05"
      })
      anova_df
    }, error = function(e) NULL)

    overall_p <- NA
    nonlin_p <- NA
    overall_sig <- NA_character_
    nonlin_sig <- NA_character_
    if (!is.null(an) && nrow(an) >= 2) {
      overall_p <- an[1, "P"]
      nonlin_p <- an[2, "P"]
      overall_sig <- an[1, "P.sig"]
      nonlin_sig <- an[2, "P.sig"]
    }

    logs <<- c(logs, list(log_entry(paste("RCS", model_label),
      paste0("Overall: ", overall_sig, ", Non-linear: ", nonlin_sig))))

    hr <- tryCatch({
      suppressWarnings({
        p <- eval(substitute(
          Predict(fit, var, fun = exp, conf.int = 0.95, ref.zero = TRUE),
          list(var = as.name(exposure))
        ))
        as.data.frame(p)
      })
    }, error = function(e) {
      tryCatch({
        suppressWarnings({
          p <- Predict(fit, fun = exp, conf.int = 0.95)
          as.data.frame(p)
        })
      }, error = function(e2) NULL)
    })

    if (is.null(hr)) return(list(
      overall_p = overall_p, nonlin_p = nonlin_p,
      overall_sig = overall_sig, nonlin_sig = nonlin_sig,
      plot_base64 = NULL
    ))

    hr_vals <- hr$yhat[!is.na(hr$yhat) & is.finite(hr$yhat)]
    x_ref_idx <- which.min(abs(hr_vals))
    x_ref_x <- hr[[exposure]][!is.na(hr$yhat) & is.finite(hr$yhat)][x_ref_idx]

    p <- tryCatch({
      ggplot(hr, aes_string(x = exposure, y = "yhat")) +
        geom_ribbon(aes_string(ymin = "lower", ymax = "upper"),
                    fill = "#d1e3da", alpha = 1) +
        geom_line(color = "#1fab89", linewidth = 1.2) +
        geom_vline(xintercept = x_ref_x, linetype = "dashed", color = "grey50") +
        geom_hline(yintercept = 1, linetype = "dashed", color = "grey50") +
        labs(
          title = paste0(model_label, " (In-hospital mortality)"),
          x = exposure,
          y = "HR (95% CI)"
        ) +
        theme_bw() +
        theme(
          panel.grid = element_blank(),
          axis.text = element_text(colour = "black", size = 6),
          axis.title = element_text(colour = "black", size = 8),
          plot.title = element_text(size = 8)
        ) +
        annotate("text", x = Inf, y = Inf, hjust = 1.1, vjust = 1.5,
                 label = paste0("Overall: ", overall_sig, "\n",
                                "Non-linear: ", nonlin_sig),
                 size = 3, colour = "black")
    }, error = function(e) NULL)

    plot_b64 <- tryCatch(
      ggplot_to_base64(p, width = 12, height = 8, units = "cm", dpi = 300),
      error = function(e) NULL
    )

    hr_data <- list()
    n_points <- min(100, nrow(hr))
    idx <- round(seq(1, nrow(hr), length.out = n_points))
    for (i in idx) {
      hr_data[[length(hr_data) + 1]] <- list(
        x = hr[[exposure]][i],
        yhat = round(hr$yhat[i], 4),
        lower = round(hr$lower[i], 4),
        upper = round(hr$upper[i], 4)
      )
    }

    list(
      overall_p = overall_p,
      nonlin_p = nonlin_p,
      overall_sig = overall_sig,
      nonlin_sig = nonlin_sig,
      reference = x_ref_x,
      plot_base64 = plot_b64,
      hr_data = hr_data
    )
    }, error = function(e) {
      logs <<- c(logs, list(log_entry(paste("RCS", model_label), paste("Model processing error:", e$message))))
      list(
        overall_p = NA, nonlin_p = NA,
        overall_sig = NA_character_, nonlin_sig = NA_character_,
        reference = NA, plot_base64 = NULL, hr_data = list()
      )
    })
  }

  results$model1 <- process_model(fit1, "Model 1")
  results$model2 <- process_model(fit2, "Model 2")

  if (!is.null(results$model1) && !is.null(results$model1$plot_base64)) {
    results$plot_base64 <- results$model1$plot_base64
  } else if (!is.null(results$model2) && !is.null(results$model2$plot_base64)) {
    results$plot_base64 <- results$model2$plot_base64
  }

  list(rcs = results, log = logs)
}

main <- function() {
  logs <- list()
  options(warn = -1)
  logs <- c(logs, list(log_entry("Init", "R RCS Analysis Engine starting...")))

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
      rcs = NULL, lowess = NULL,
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

  rcs_result <- run_rcs_analysis(df, exposure_col, covariates, time_col, event_col, list())
  logs <- c(logs, rcs_result$log)

  logs <- c(logs, list(log_entry("Complete", "R RCS analysis completed")))

  result <- list(
    rcs = rcs_result$rcs,
    lowess = NULL,
    log = logs
  )

  write_stdout_json(result)
}

main()
