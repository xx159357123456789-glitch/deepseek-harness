#####
# Subgroup Analysis Engine - R Implementation
# Based on 1-Data/4-subgroups/4-subgroups-cox.R
# Stratified Cox + interaction test + multi-panel forest plot
#
# Usage: Rscript r_subgroup.R < input.json > output.json
#####

suppressPackageStartupMessages({
  library(jsonlite)
  library(base64enc)
  library(survival)
  library(ggplot2)
  library(dplyr)
  library(tidyr)
  library(patchwork)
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

fit_cox_stratum <- function(df_sub, exposure, covariates, time_col, event_col) {
  model_cols <- unique(c(exposure, covariates))
  model_cols <- model_cols[model_cols %in% names(df_sub)]
  df_model <- df_sub[, c(time_col, event_col, model_cols), drop = FALSE]
  df_model <- ensure_numeric(df_model, model_cols)
  df_model[[time_col]] <- as.numeric(df_model[[time_col]])
  df_model[[event_col]] <- as.numeric(df_model[[event_col]])
  df_model <- df_model[complete.cases(df_model), ]

  if (nrow(df_model) < 20 || sum(df_model[[event_col]]) < 5) {
    return(list(
      n = nrow(df_model),
      events = as.integer(sum(df_model[[event_col]])),
      hr = NULL, ci_lower = NULL, ci_upper = NULL, p_value = NULL
    ))
  }

  adj_str <- if (length(covariates) > 0) paste(" +", paste(covariates, collapse = " + ")) else ""
  fml <- as.formula(paste0("Surv(", time_col, ", ", event_col, ") ~ ", exposure, adj_str))

  fit <- tryCatch(coxph(fml, data = df_model), error = function(e) NULL)
  if (is.null(fit)) {
    return(list(n = nrow(df_model), events = as.integer(sum(df_model[[event_col]])),
                hr = NULL, ci_lower = NULL, ci_upper = NULL, p_value = NULL))
  }

  if (!(exposure %in% rownames(summary(fit)$coefficients))) {
    return(list(n = nrow(df_model), events = as.integer(sum(df_model[[event_col]])),
                hr = NULL, ci_lower = NULL, ci_upper = NULL, p_value = NULL))
  }

  s <- summary(fit)
  ci <- s$conf.int
  coef_tbl <- s$coefficients
  idx <- which(rownames(ci) == exposure)

  list(
    n = nrow(df_model),
    events = as.integer(sum(df_model[[event_col]])),
    hr = round(ci[idx, "exp(coef)"], 3),
    ci_lower = round(ci[idx, "lower .95"], 3),
    ci_upper = round(ci[idx, "upper .95"], 3),
    p_value = round(coef_tbl[idx, "Pr(>|z|)"], 4)
  )
}

test_interaction <- function(df, exposure, subgroup_var, covariates, time_col, event_col) {
  adj_covs <- setdiff(covariates, subgroup_var)
  adj_str <- if (length(adj_covs) > 0) paste(" +", paste(adj_covs, collapse = " + ")) else ""
  fml_int <- as.formula(paste0("Surv(", time_col, ", ", event_col, ") ~ ",
                                exposure, " * ", subgroup_var, adj_str))

  fit <- tryCatch(coxph(fml_int, data = df), error = function(e) NULL)
  if (is.null(fit)) return(list(p_interaction = NA, hr_interaction = NA))

  s <- summary(fit)
  ci <- s$conf.int
  coef_tbl <- s$coefficients
  int_term <- paste0(exposure, ":", subgroup_var)
  alt_int <- paste0(subgroup_var, ":", exposure)

  idx <- which(rownames(coef_tbl) == int_term | rownames(coef_tbl) == alt_int)
  if (length(idx) == 0) {
    for (i in seq_len(nrow(coef_tbl))) {
      if (grepl(exposure, rownames(coef_tbl)[i]) && grepl(subgroup_var, rownames(coef_tbl)[i])) {
        idx <- i
        break
      }
    }
  }

  if (length(idx) == 0) return(list(p_interaction = NA, hr_interaction = NA))

  list(
    p_interaction = round(coef_tbl[idx[1], "Pr(>|z|)"], 4),
    hr_interaction = round(ci[idx[1], "exp(coef)"], 3)
  )
}

run_subgroup_analysis <- function(data, exposure, covariates, time_col, event_col, logs) {
  df <- data
  df[[time_col]] <- as.numeric(df[[time_col]])
  df[[event_col]] <- as.numeric(df[[event_col]])
  df[[exposure]] <- as.numeric(df[[exposure]])
  df <- df[!is.na(df[[time_col]]) & df[[time_col]] > 0, ]

  if ("age" %in% names(df)) {
    df$Age_group <- cut(df$age,
                        breaks = c(-Inf, 65, 75, Inf),
                        labels = c("<65", "65-75", ">75"))
  }

  if ("gender" %in% names(df)) {
    df$Gender_group <- factor(ifelse(df$gender == 1, "Male", "Female"),
                               levels = c("Male", "Female"))
  }

  total_result <- fit_cox_stratum(df, exposure, covariates, time_col, event_col)
  logs <- c(logs, list(log_entry("Overall", paste("n =", total_result$n, "HR =", total_result$hr))))

  subgroups <- list()
  subgroup_vars <- c()

  if ("Age_group" %in% names(df)) {
    subgroup_vars <- c(subgroup_vars, "Age_group")
    for (grp in levels(df$Age_group)) {
      sub_df <- df[df$Age_group == grp & !is.na(df$Age_group), ]
      res <- fit_cox_stratum(sub_df, exposure, covariates, time_col, event_col)
      res$subgroup <- paste0("Age ", grp)
      res$category <- "Age"
      subgroups[[length(subgroups) + 1]] <- res
      logs <- c(logs, list(log_entry("Subgroup", paste0("Age ", grp, ": n=", res$n, " HR=", res$hr))))
    }

    int_res <- test_interaction(df, exposure, "Age_group", covariates, time_col, event_col)
    for (i in (length(subgroups) - 2):length(subgroups)) {
      subgroups[[i]]$p_interaction <- int_res$p_interaction
    }
    logs <- c(logs, list(log_entry("Interaction", paste("Age_group p_int =", int_res$p_interaction))))
  }

  if ("Gender_group" %in% names(df)) {
    subgroup_vars <- c(subgroup_vars, "Gender_group")
    for (grp in levels(df$Gender_group)) {
      sub_df <- df[df$Gender_group == grp & !is.na(df$Gender_group), ]
      res <- fit_cox_stratum(sub_df, exposure, covariates, time_col, event_col)
      res$subgroup <- grp
      res$category <- "Gender"
      subgroups[[length(subgroups) + 1]] <- res
      logs <- c(logs, list(log_entry("Subgroup", paste0(grp, ": n=", res$n, " HR=", res$hr))))
    }

    int_res <- test_interaction(df, exposure, "Gender_group", covariates, time_col, event_col)
    for (i in (length(subgroups) - 1):length(subgroups)) {
      subgroups[[i]]$p_interaction <- int_res$p_interaction
    }
    logs <- c(logs, list(log_entry("Interaction", paste("Gender_group p_int =", int_res$p_interaction))))
  }

  plot_data <- list(list(
    subgroup = "Overall", category = "Total",
    n = total_result$n, events = total_result$events,
    hr = total_result$hr, ci_lower = total_result$ci_lower,
    ci_upper = total_result$ci_upper, p_value = total_result$p_value,
    p_interaction = NA
  ))
  for (sg in subgroups) {
    plot_data[[length(plot_data) + 1]] <- sg
  }

  `%||%` <- function(a, b) if (is.null(a)) b else a

  plot_df <- do.call(rbind, lapply(plot_data, function(x) {
    data.frame(
      subgroup = x$subgroup %||% NA,
      category = x$category %||% NA,
      n = x$n %||% NA,
      events = x$events %||% NA,
      hr = if (is.null(x$hr)) NA else x$hr,
      ci_lower = if (is.null(x$ci_lower)) NA else x$ci_lower,
      ci_upper = if (is.null(x$ci_upper)) NA else x$ci_upper,
      p_value = if (is.null(x$p_value)) NA else x$p_value,
      p_interaction = if (is.null(x$p_interaction)) NA else x$p_interaction,
      stringsAsFactors = FALSE
    )
  }))

  plot_df <- plot_df[!is.na(plot_df$hr), ]

  if (nrow(plot_df) == 0) {
    logs <- c(logs, list(log_entry("Forest Plot", "No data for forest plot")))
    return(list(overall = total_result, subgroups = subgroups, plot_base64 = NULL, log = logs))
  }

  plot_df$P_sig <- factor(ifelse(plot_df$p_value < 0.05, "< 0.05", ">= 0.05"),
                           levels = c("< 0.05", ">= 0.05"))
  plot_df$id <- seq_len(nrow(plot_df))

  p1 <- ggplot(plot_df, aes(x = "Subgroup", y = reorder(factor(id), -id))) +
    geom_rect(aes(xmin = -Inf, xmax = Inf, ymin = id - 0.5, ymax = id + 0.5),
              fill = ifelse(plot_df$id %% 2 == 0, "#eff3f2", "white"), alpha = 0.5,
              inherit.aes = FALSE) +
    geom_text(aes(label = subgroup), hjust = 0.5, size = 2.5) +
    theme_minimal() +
    theme(axis.text = element_blank(), axis.ticks = element_blank(),
          axis.title.y = element_blank(), panel.grid = element_blank(),
          plot.margin = unit(rep(0, 4), "cm")) +
    labs(x = "Subgroup", y = "") +
    scale_x_discrete(position = "top")

  p2 <- ggplot(plot_df, aes(x = "N", y = reorder(factor(id), -id))) +
    geom_rect(aes(xmin = -Inf, xmax = Inf, ymin = id - 0.5, ymax = id + 0.5),
              fill = ifelse(plot_df$id %% 2 == 0, "#eff3f2", "white"), alpha = 0.5,
              inherit.aes = FALSE) +
    geom_text(aes(label = n), size = 2.5, hjust = 0.5) +
    theme_minimal() +
    theme(axis.text = element_blank(), axis.ticks = element_blank(),
          axis.title.y = element_blank(), panel.grid = element_blank(),
          plot.margin = unit(rep(0, 4), "cm")) +
    labs(x = "N", y = "") +
    scale_x_discrete(position = "top")

  p3 <- ggplot(plot_df, aes(x = hr, y = reorder(factor(id), -id), fill = P_sig, colour = P_sig)) +
    geom_vline(xintercept = 1, linetype = "dashed", colour = "grey50", linewidth = 0.5) +
    geom_errorbarh(aes(xmin = ci_lower, xmax = ci_upper), size = 0.5, height = 0.5) +
    geom_point(size = 3, shape = 21) +
    scale_fill_manual(values = c("< 0.05" = "red", ">= 0.05" = "grey50"), name = "P value") +
    scale_colour_manual(values = c("< 0.05" = "red", ">= 0.05" = "grey50")) +
    theme_minimal() +
    theme(axis.title.y = element_blank(), axis.text.y = element_blank(),
          axis.ticks.y = element_blank(), legend.position = "none",
          panel.grid = element_blank(), panel.background = element_blank()) +
    labs(x = "HR", y = "")

  p4 <- ggplot(plot_df, aes(x = "P_value", y = reorder(factor(id), -id))) +
    geom_rect(aes(xmin = -Inf, xmax = Inf, ymin = id - 0.5, ymax = id + 0.5),
              fill = ifelse(plot_df$id %% 2 == 0, "#eff3f2", "white"), alpha = 0.5,
              inherit.aes = FALSE) +
    geom_text(aes(label = ifelse(is.na(p_value), "", sprintf("%.3f", p_value))),
              size = 2.5, hjust = 0.5) +
    theme_minimal() +
    theme(axis.text = element_blank(), axis.ticks = element_blank(),
          axis.title.y = element_blank(), panel.grid = element_blank(),
          plot.margin = unit(rep(0, 4), "cm")) +
    labs(x = "P value", y = "") +
    scale_x_discrete(position = "top")

  p5 <- ggplot(plot_df, aes(x = "P_int", y = reorder(factor(id), -id))) +
    geom_rect(aes(xmin = -Inf, xmax = Inf, ymin = id - 0.5, ymax = id + 0.5),
              fill = ifelse(plot_df$id %% 2 == 0, "#eff3f2", "white"), alpha = 0.5,
              inherit.aes = FALSE) +
    geom_text(aes(label = ifelse(is.na(p_interaction), "", sprintf("%.3f", p_interaction))),
              size = 2.5, hjust = 0.5) +
    theme_minimal() +
    theme(axis.text = element_blank(), axis.ticks = element_blank(),
          axis.title.y = element_blank(), panel.grid = element_blank(),
          plot.margin = unit(rep(0, 4), "cm")) +
    labs(x = "P interaction", y = "") +
    scale_x_discrete(position = "top")

  final_plot <- p1 + p2 + p3 + p4 + p5 +
    plot_layout(ncol = 5, widths = c(0.6, 0.2, 1.2, 0.2, 0.2))

  plot_b64 <- tryCatch(
    ggplot_to_base64(final_plot, width = 20, height = 16, units = "cm", dpi = 300),
    error = function(e) NULL
  )

  logs <- c(logs, list(log_entry("Forest Plot", paste("Generated with", nrow(plot_df), "rows"))))

  list(overall = total_result, subgroups = subgroups, plot_base64 = plot_b64, log = logs)
}

main <- function() {
  logs <- list()
  logs <- c(logs, list(log_entry("Init", "R Subgroup Analysis Engine starting...")))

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
      overall = NULL, subgroups = list(), plot_base64 = NULL,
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

  sg_result <- run_subgroup_analysis(df, exposure_col, covariates, time_col, event_col, list())
  logs <- c(logs, sg_result$log)

  logs <- c(logs, list(log_entry("Complete", "R Subgroup analysis completed")))

  result <- list(
    overall = sg_result$overall,
    subgroups = sg_result$subgroups,
    plot_base64 = sg_result$plot_base64,
    log = logs
  )

  write_stdout_json(result)
}

main()
