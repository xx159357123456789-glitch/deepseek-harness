#####
# r_table1.R - Baseline Table Generation via stdin/stdout JSON
# Called by Node.js backend: Rscript r_table1.R < input.json > output.json
#####

# Detect script directory (works under Rscript)
script_dir <- tryCatch({
  args <- commandArgs(trailingOnly = FALSE)
  file_arg <- args[grep("--file=", args, fixed = TRUE)][1]
  script_path <- sub("--file=", "", file_arg, fixed = TRUE)
  dirname(normalizePath(script_path, winslash = "/", mustWork = FALSE))
}, error = function(e) getwd())

source(file.path(script_dir, "my_fun.R"))
source(file.path(script_dir, "r_common.R"))

suppressPackageStartupMessages({
  library(jsonlite)
  library(base64enc)
})

main <- function() {
  logs <- list()

  # Read input from stdin
  input <- read_stdin_json()
  session_dir <- input$session_dir %||% "."

  logs <- c(logs, list(log_entry("Table1", paste("Session:", session_dir))))

  # Load patient data
  result <- load_patient_data(input)
  df <- result$df
  logs <- c(logs, result$log)

  if (nrow(df) == 0) {
    cat(toJSON(output_error("No patient data available", logs), auto_unbox = TRUE))
    return(invisible())
  }

  # Determine variables to include
  exclude_cols <- c("stay_id", "hadm_id", "subject_id", "intime", "outtime",
                    "admittime", "dischtime", "deathtime", "dod")

  user_covariates <- input$covariates
  if (!is.null(user_covariates) && length(user_covariates) > 0) {
    keep_cols <- c()
    for (cov in user_covariates) {
      if (cov %in% names(df)) {
        keep_cols <- c(keep_cols, cov)
      } else {
        matches <- grep(cov, names(df), value = TRUE, ignore.case = TRUE)
        if (length(matches) > 0) keep_cols <- c(keep_cols, matches[1])
      }
    }
    outcome_candidates <- c("Outcome", "outcome", "hospital_expire_flag", "in_hospital_death")
    outcome_col_found <- NULL
    for (cand in outcome_candidates) {
      if (cand %in% names(df)) { outcome_col_found <- cand; break }
    }
    avail_vars <- unique(c(outcome_col_found, keep_cols))
    avail_vars <- intersect(avail_vars, names(df))
    logs <- c(logs, list(log_entry("Table1", paste("Using", length(avail_vars),
                 "user-selected variables from", ncol(df), "columns"))))
  } else {
    avail_vars <- setdiff(names(df), exclude_cols)
  }

  # Check for Outcome (event) column
  outcome_col <- input$event_col %||% "Outcome"
  p_value_method <- input$p_value_method %||% "wilcoxon_fisher"
  exposure_col_name <- input$exposure_col %||% "SIRI"
  two_group_continuous <- input$two_group_continuous %||% "wilcoxon"
  multi_group_continuous <- input$multi_group_continuous %||% "kruskal_wallis"
  two_group_categorical <- input$two_group_categorical %||% "fisher"
  multi_group_categorical <- input$multi_group_categorical %||% "chisq_simulated"
  if (!outcome_col %in% names(df)) {
    for (cand in c("outcome", "Outcome", "hospital_expire_flag", "in_hospital_death")) {
      if (cand %in% names(df)) { outcome_col <- cand; break }
    }
  }

  logs <- c(logs, list(log_entry("Table1", paste("Variables:", length(avail_vars),
               "Outcome:", outcome_col, "Rows:", nrow(df)))))

  if (!exposure_col_name %in% names(df)) {
    comp_result <- compute_compound_exposure(df, exposure_col_name, logs,
                                             preferred_cols = input$exposure_csv_names)
    df <- comp_result$df
    exposure_col_name <- comp_result$exposure_col
    logs <- comp_result$logs
  }

  # P99 winsorization for outlier-prone continuous variables
  remove_outliers <- input$remove_outliers %||% FALSE
  outlier_method <- input$outlier_method %||% "p99_winsorize"
  outlier_multiplier <- input$outlier_iqr_multiplier %||% 1.5
  outlier_vars_input <- input$outlier_vars %||% c("SIRI", "Glucose", "Wbc", "Platelet", "Creatinine", "Bun")
  if (isTRUE(remove_outliers) && outlier_method != "none") {
    winsor_cols <- c()
    for (pat in outlier_vars_input) {
      pat_lower <- tolower(pat)
      found <- FALSE
      for (col in names(df)) {
        col_lower <- tolower(col)
        if (col_lower == pat_lower || grepl(paste0("^", pat_lower), col_lower)) {
          winsor_cols <- c(winsor_cols, col)
          found <- TRUE
          break
        }
      }
      if (!found && pat %in% names(df)) {
        winsor_cols <- c(winsor_cols, pat)
      }
    }
    winsor_cols <- unique(winsor_cols)
    if (length(winsor_cols) > 0) {
      if (outlier_method == "p99_winsorize") {
        for (col in winsor_cols) {
          if (col %in% names(df)) {
            q99 <- quantile(df[[col]], 0.99, na.rm = TRUE)
            q01 <- quantile(df[[col]], 0.01, na.rm = TRUE)
            df[[col]] <- pmin(pmax(df[[col]], q01), q99)
          }
        }
        logs <- c(logs, list(log_entry("Table1", paste("P99 bilateral winsorization applied to",
                     length(winsor_cols), "variables:", paste(winsor_cols, collapse=", ")))))
      } else if (outlier_method == "p99_upper") {
        for (col in winsor_cols) {
          if (col %in% names(df)) {
            q99 <- quantile(df[[col]], 0.99, na.rm = TRUE)
            df[[col]] <- pmin(df[[col]], q99)
          }
        }
        logs <- c(logs, list(log_entry("Table1", paste("P99 upper winsorization applied to",
                     length(winsor_cols), "variables:", paste(winsor_cols, collapse=", ")))))
      } else if (outlier_method == "iqr") {
        for (col in winsor_cols) {
          if (col %in% names(df)) {
            q <- quantile(df[[col]], c(0.25, 0.75), na.rm = TRUE)
            iqr_val <- q[2] - q[1]
            lower <- q[1] - outlier_multiplier * iqr_val
            upper <- q[2] + outlier_multiplier * iqr_val
            df[[col]] <- pmin(pmax(df[[col]], lower), upper)
          }
        }
        logs <- c(logs, list(log_entry("Table1", paste("IQR outlier removal (",
                     outlier_multiplier, "x) applied to", length(winsor_cols), "variables"))))
      } else if (outlier_method == "zscore") {
        for (col in winsor_cols) {
          if (col %in% names(df)) {
            mn <- mean(df[[col]], na.rm = TRUE)
            sd_val <- sd(df[[col]], na.rm = TRUE)
            if (sd_val > 0) {
              df[[col]] <- ifelse(abs((df[[col]] - mn) / sd_val) > 3, NA, df[[col]])
            }
          }
        }
        logs <- c(logs, list(log_entry("Table1", paste("Z-score outlier removal (|Z|>3) applied to",
                     length(winsor_cols), "variables"))))
      }
    }
  }

  do_impute <- input$impute %||% FALSE
  impute_method_raw <- input$impute_method %||% "mice"
  mice_method <- switch(impute_method_raw,
    mice = "rf", rf = "rf", pmm = "pmm",
    median = "pmm", mean = "pmm", knn = "rf",
    "rf")
  if (isTRUE(do_impute)) {
    tryCatch({
      if (!requireNamespace("mice", quietly = TRUE)) {
        logs <- c(logs, list(log_entry("Warning", "mice package not available, skipping imputation")))
      } else {
        exclude_from_imp <- c("stay_id", "hadm_id", "subject_id", "intime", "outtime",
                              "admittime", "dischtime", "deathtime", "dod", outcome_col,
                              "race")
        siri_components <- c("neutrophil_count_10^9/L_whole_stay_max",
                             "neutrophil_count_10^9/L_whole_stay_mean",
                             "neutrophil_count_10^9/L_whole_stay_min",
                             "monocyte_count_10^9/L_whole_stay_max",
                             "monocyte_count_10^9/L_whole_stay_mean",
                             "monocyte_count_10^9/L_whole_stay_min",
                             "lymphocyte_count_10^9/L_whole_stay_max",
                             "lymphocyte_count_10^9/L_whole_stay_mean",
                             "lymphocyte_count_10^9/L_whole_stay_min",
                             "Neutrophil", "Monocyte", "Lymphocyte")
        albumin_cols <- c("albumin_max", "albumin_whole_stay_max", "albumin_whole_stay_mean",
                          "albumin_whole_stay_min", "Albumin", "albumin_g/dL_whole_stay_max")
        exclude_from_imp <- unique(c(exclude_from_imp, siri_components, albumin_cols))
        df_imp <- df[, !names(df) %in% exclude_from_imp, drop = FALSE]
        factor_cols <- names(df_imp)[sapply(df_imp, is.factor)]
        for (fc in factor_cols) df_imp[[fc]] <- as.numeric(df_imp[[fc]])

        numeric_cols <- names(df_imp)[sapply(df_imp, function(x) is.numeric(x) || all(is.na(x)))]
        df_imp <- df_imp[, numeric_cols, drop = FALSE]

        n_missing <- sum(is.na(df_imp))
        if (n_missing > 0) {
          imp_result <- mice::mice(df_imp, method = mice_method, m = 5, maxit = 5,
                                   seed = 123, printFlag = FALSE)
          df_completed <- mice::complete(imp_result, action = 4)
          for (col in names(df_completed)) {
            if (col %in% names(df)) df[[col]] <- df_completed[[col]]
          }
          logs <- c(logs, list(log_entry("Table1", paste("Multiple imputation done:",
                       mice_method, "method,", n_missing, "NA values filled, dataset #4 used"))))
        } else {
          logs <- c(logs, list(log_entry("Table1", "No missing values, imputation skipped")))
        }
      }
    }, error = function(e) {
      logs <<- c(logs, list(log_entry("Warning", paste("Imputation failed:", e$message))))
    })
  }

  # Convert numeric binary variables to factors for proper display
  for (col in names(df)) {
    vals <- na.omit(df[[col]])
    if (is.numeric(vals) && length(unique(vals)) <= 3) {
      if (all(vals %in% c(0, 1))) {
        df[[col]] <- factor(df[[col]], levels = c(0, 1), labels = c("No", "Yes"))
      } else if (all(vals %in% c(0, 1, 2))) {
        df[[col]] <- factor(df[[col]], levels = c(0, 1, 2), labels = c("No", "Yes", "Unknown"))
      }
    }
  }

  # Also convert outcome to factor
  if (outcome_col %in% names(df)) {
    outcome_vals <- na.omit(df[[outcome_col]])
    if (is.numeric(outcome_vals) && all(outcome_vals %in% c(0, 1))) {
      df[[outcome_col]] <- factor(df[[outcome_col]], levels = c(0, 1), labels = c("Alive", "Death"))
      logs <- c(logs, list(log_entry("Table1", "Converted Outcome to factor: Alive/Death")))
    }
  }

  rename_map <- c(
    age = "Age", gender = "Gender", los_hospital = "Hosp_days",
    race_black = "Race_black", race_white = "Race_white",
    race_asian = "Race_asian", race_other = "Race_other",
    wbc_max = "Wbc", hemoglobin_max = "Hemoglobin",
    hematocrit_max = "Hematocrit", platelet_max = "Platelet",
    rbc_max = "Rbc", mcv_max = "Mcv", mch_max = "Mch",
    mchc_max = "Mchc", rdw_max = "Rdw",
    glucose_max = "Glucose", creatinine_max = "Creatinine",
    bun_max = "Bun", albumin_max = "Albumin",
    sodium_max = "Sodium", potassium_max = "Potassium",
    chloride_max = "Chloride", bicarbonate_max = "Bicarbonate",
    calcium_max = "Calcium", aniongap_max = "Aniongap",
    `neutrophil_count_10^9/L_whole_stay_max` = "Neutrophil",
    `lymphocyte_count_10^9/L_whole_stay_max` = "Lymphocyte",
    myocardial_infarct = "Myocardial_infarct",
    congestive_heart_failure = "Congestive_heart_failure",
    peripheral_vascular_disease = "Peripheral_vascular_disease",
    cerebrovascular_disease = "Cerebrovascular_disease",
    dementia = "Dementia", chronic_pulmonary_disease = "Chronic_pulmonary_disease",
    rheumatic_disease = "Rheumatic_disease", peptic_ulcer_disease = "Peptic_ulcer_disease",
    mild_liver_disease = "Mild_liver_disease", diabetes_without_cc = "Diabetes_without_cc",
    diabetes_with_cc = "Diabetes_with_cc", paraplegia = "Paraplegia",
    renal_disease = "Renal_disease", malignant_cancer = "Malignant_cancer",
    severe_liver_disease = "Severe_liver_disease",
    metastatic_solid_tumor = "Metastatic_solid_tumor",
    charlson_comorbidity_index = "Charlson_comorbidity_index",
    age_score = "Age_score"
  )
  for (old_name in names(rename_map)) {
    if (old_name %in% names(df) && !(rename_map[old_name] %in% names(df))) {
      names(df)[names(df) == old_name] <- rename_map[old_name]
      if (old_name %in% avail_vars) {
        avail_vars[avail_vars == old_name] <- rename_map[old_name]
      }
    }
  }
  if ("race" %in% avail_vars) {
    avail_vars <- setdiff(avail_vars, "race")
  }

  table_vars <- setdiff(avail_vars, outcome_col)

  ref_order <- c("Hosp_days", "Gender", "Age",
    "Race_black", "Race_other", "Race_white", "Race_asian",
    "Age_score",
    "Myocardial_infarct", "Congestive_heart_failure",
    "Peripheral_vascular_disease", "Cerebrovascular_disease",
    "Dementia", "Chronic_pulmonary_disease",
    "Rheumatic_disease", "Peptic_ulcer_disease",
    "Mild_liver_disease", "Diabetes_without_cc", "Diabetes_with_cc",
    "Paraplegia", "Renal_disease", "Malignant_cancer",
    "Severe_liver_disease", "Metastatic_solid_tumor",
    "Charlson_comorbidity_index",
    "Bicarbonate", "Bun", "Calcium", "Chloride", "Creatinine",
    "Glucose", "Sodium", "Potassium",
    "Hematocrit", "Hemoglobin", "Mch", "Mchc", "Mcv",
    "Platelet", "Rbc", "Rdw", "Wbc",
    "Neutrophil", "Lymphocyte", "Albumin",
    "SIRI")
  ordered_vars <- c()
  for (v in ref_order) {
    if (v %in% table_vars) ordered_vars <- c(ordered_vars, v)
  }
  remaining <- setdiff(table_vars, ordered_vars)
  table_vars <- c(ordered_vars, remaining)

  grouped_vars <- table_vars
  if (!(exposure_col_name %in% grouped_vars)) {
    grouped_vars <- c(grouped_vars, exposure_col_name)
  }

  summary <- baseline_summary_list(df, table_vars, group_by = outcome_col)
  logs <- c(logs, list(log_entry("Table1", paste("Summarized", length(summary), "variables"))))

  # Generate overall table (no grouping)
  tbl_overall <- tryCatch({
    baseline_tb_fun(
      df, vars = table_vars,
      group = FALSE,
      group_by = outcome_col,
      missing = "no",
      output_dir = session_dir,
      file_name = "table1_overall",
      p_value_method = p_value_method,
      two_group_continuous = two_group_continuous,
      multi_group_continuous = multi_group_continuous,
      two_group_categorical = two_group_categorical,
      multi_group_categorical = multi_group_categorical
    )
  }, error = function(e) { message("table1_overall error: ", e$message); NULL })

  # Generate grouped table (by outcome)
  tbl_grouped <- tryCatch({
    baseline_tb_fun(
      df, vars = grouped_vars,
      group = TRUE,
      group_by = outcome_col,
      p_cut = 0.05,
      missing = "no",
      output_dir = session_dir,
      file_name = "table1_grouped",
      p_value_method = p_value_method,
      two_group_continuous = two_group_continuous,
      multi_group_continuous = multi_group_continuous,
      two_group_categorical = two_group_categorical,
      multi_group_categorical = multi_group_categorical
    )
  }, error = function(e) { message("table1_grouped error: ", e$message); NULL })

  quartile_table <- NULL
  quartile_docx <- NULL
  exposure_transform <- input$exposure_transform %||% "quartile"

  if (!exposure_col_name %in% names(df)) {
    message(paste0("[QUARTILE] exposure_col '", exposure_col_name, "' not in df, computing compound..."))
    comp_result <- compute_compound_exposure(df, exposure_col_name, logs,
                                             preferred_cols = input$exposure_csv_names)
    df <- comp_result$df
    exposure_col_name <- comp_result$exposure_col
    logs <- comp_result$logs
    message(paste0("[QUARTILE] after compute: exposure_col='", exposure_col_name,
                   "' in_df=", exposure_col_name %in% names(df)))
  }

  if (exposure_col_name %in% names(df)) {
    exp_vals <- as.numeric(as.character(df[[exposure_col_name]]))
    message(paste0("[QUARTILE] exp_vals: n=", length(exp_vals),
                   " nonNA=", sum(!is.na(exp_vals))))
    if (sum(!is.na(exp_vals)) > 10) {

      if (exposure_transform == "quartile") {
        qs <- quantile(exp_vals, probs = c(0, 0.25, 0.5, 0.75, 1), na.rm = TRUE)
        df$Exposure_Group <- cut(exp_vals, breaks = qs,
                                  labels = c("Q1", "Q2", "Q3", "Q4"),
                                  include.lowest = TRUE)
        group_labels <- c("Q1", "Q2", "Q3", "Q4")
      } else if (exposure_transform == "tertile") {
        qs <- quantile(exp_vals, probs = c(0, 1/3, 2/3, 1), na.rm = TRUE)
        df$Exposure_Group <- cut(exp_vals, breaks = qs,
                                  labels = c("T1", "T2", "T3"),
                                  include.lowest = TRUE)
        group_labels <- c("T1", "T2", "T3")
      } else {
        med_val <- median(exp_vals, na.rm = TRUE)
        df$Exposure_Group <- ifelse(exp_vals >= med_val, "High", "Low")
        df$Exposure_Group <- factor(df$Exposure_Group, levels = c("Low", "High"))
        group_labels <- c("Low", "High")
      }

      q_vars <- setdiff(table_vars, c("Exposure_Group"))
      if (!(exposure_col_name %in% q_vars)) {
        q_vars <- c(q_vars, exposure_col_name)
      }
      tbl_quartile <- tryCatch({
        baseline_tb_fun(
          df, vars = q_vars,
          group = TRUE,
          group_by = "Exposure_Group",
          p_cut = 0.05,
          missing = "no",
          output_dir = session_dir,
          file_name = "table1_exposure_group",
          p_value_method = p_value_method,
          two_group_continuous = two_group_continuous,
          multi_group_continuous = multi_group_continuous,
          two_group_categorical = two_group_categorical,
          multi_group_categorical = multi_group_categorical
        )
      }, error = function(e) { message("table1_exposure_group error: ", e$message); NULL })

      groups <- levels(factor(df$Exposure_Group))
      g_n <- as.integer(table(df$Exposure_Group))
      g_low <- sapply(groups, function(g) min(exp_vals[df$Exposure_Group == g], na.rm = TRUE))
      g_high <- sapply(groups, function(g) max(exp_vals[df$Exposure_Group == g], na.rm = TRUE))

      quartile_table <- list(
        range = data.frame(
          Group = groups, n = g_n,
          low = g_low, high = g_high,
          range = paste0(round(g_low, 3), "-", round(g_high, 3)),
          stringsAsFactors = FALSE
        ),
        group_counts = as.list(g_n),
        group_labels = as.list(group_labels)
      )
      quartile_docx <- file.path(session_dir, "table1_exposure_group_grouped.docx")
      logs <- c(logs, list(log_entry("Table1", paste("Exposure group table:", exposure_col_name, "transform:", exposure_transform))))
    }
  }

  summary_array <- if (length(summary) > 0) unname(summary) else list()

  output <- list(
    success = TRUE,
    n_patients = nrow(df),
    n_variables = length(summary),
    outcome_col = outcome_col,
    outcome_counts = if (outcome_col %in% names(df)) as.list(table(df[[outcome_col]])) else list(),
    summary = summary_array,
    docx_files = list(
      overall = file.path(session_dir, "table1_overall_overall.docx"),
      grouped = file.path(session_dir, "table1_grouped_grouped.docx"),
      quartile = quartile_docx
    ),
    quartile_info = quartile_table,
    log = logs
  )

  cat(toJSON(output, auto_unbox = TRUE, null = "null", digits = 4,
             pretty = FALSE, force = TRUE))
}

main()
