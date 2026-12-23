#####
# my_fun.R - 1:1 matching article baseline table format
# ALL continuous: median [IQR]
# ALL categorical: n (%)
# 2 groups: Wilcoxon + Fisher's exact
# 4 groups: Kruskal-Wallis + Fisher's exact (simulate)
#####

suppressPackageStartupMessages({
  library(dplyr)
  library(purrr)
  library(gtsummary)
  library(flextable)
})

baseline_tb_fun <- function(data, vars, group = TRUE, group_by = "Outcome",
                            p_cut = 0.05, missing = "no",
                            output_dir = ".", file_name = "table",
                            p_value_method = "wilcoxon_fisher",
                            two_group_continuous = "wilcoxon",
                            multi_group_continuous = "kruskal_wallis",
                            two_group_categorical = "fisher",
                            multi_group_categorical = "chisq_simulated") {

  data <- as.data.frame(data)
  all_vars <- intersect(vars, names(data))

  cont_vars <- c()
  cat_vars <- c()
  for (v in all_vars) {
    col_data_num <- suppressWarnings(as.numeric(as.character(na.omit(data[[v]]))))
    if (!all(is.na(col_data_num)) && length(unique(col_data_num)) > 10) {
      cont_vars <- c(cont_vars, v)
    } else {
      cat_vars <- c(cat_vars, v)
    }
  }

  for (v in cat_vars) {
    if (v %in% names(data)) {
      unique_vals <- unique(na.omit(data[[v]]))
      num_vals <- suppressWarnings(as.numeric(as.character(unique_vals)))
      if (!all(is.na(num_vals)) && all(num_vals %in% c(0, 1))) {
        data[[v]] <- factor(data[[v]], levels = c(0, 1), labels = c("0", "1"))
      }
    }
  }

  if (length(all_vars) == 0 || (length(cont_vars) == 0 && length(cat_vars) == 0)) {
    message("No valid variables for table: ", file_name)
    return(NULL)
  }

  # ALL continuous → median [IQR] with 0 decimal (integer)
  stat_list <- list()
  for (v in cont_vars) stat_list[[v]] <- "{median} [{p25}, {p75}]"
  for (v in cat_vars) stat_list[[v]] <- "{n} ({p}%)"

  if (group && group_by %in% names(data)) {
    data[[group_by]] <- factor(data[[group_by]])
    n_levels <- length(levels(data[[group_by]]))

    test_list <- list()

    if (n_levels == 2) {
      for (v in cont_vars) {
        test_list[[v]] <- if (two_group_continuous == "ttest") "t.test" else "wilcox.test"
      }
      if (two_group_categorical == "chisq") {
        for (v in cat_vars) test_list[[v]] <- "chisq.test"
      } else {
        for (v in cat_vars) test_list[[v]] <- "fisher.test"
      }
    } else {
      for (v in cont_vars) {
        test_list[[v]] <- if (multi_group_continuous == "anova") "aov" else "kruskal.test"
      }
      if (multi_group_categorical == "chisq_simulated") {
        chisq_sim <- function(data, variable, by, ...) {
          tbl <- table(data[[variable]], data[[by]])
          set.seed(123)
          result <- chisq.test(tbl, simulate.p.value = TRUE, B = 2000)
          tibble(variable = variable, p.value = result$p.value,
                 method = "Pearson's Chi-squared test (simulated)")
        }
        for (v in cat_vars) test_list[[v]] <- chisq_sim
      } else {
        fisher_sim <- function(data, variable, by, ...) {
          result <- fisher.test(data[[variable]], data[[by]], simulate.p.value = TRUE, B = 2000)
          tibble(variable = variable, p.value = result$p.value,
                 method = "Fisher's exact test (simulated)")
        }
        for (v in cat_vars) test_list[[v]] <- fisher_sim
      }
    }

    tbl <- data %>%
      select(all_of(c(all_vars, group_by))) %>%
      tbl_summary(
        by = all_of(group_by),
        statistic = stat_list,
        missing = missing
      ) %>%
      add_p(test = test_list, pvalue_fun = ~ style_pvalue(., digits = 3)) %>%
      add_overall(
        statistic = stat_list
      ) %>%
      bold_labels() %>%
      modify_header(label = "**Characteristic**") %>%
      modify_footnote(all_stat_cols() ~ NA)

  } else {
    tbl <- data %>%
      select(all_of(all_vars)) %>%
      tbl_summary(
        statistic = stat_list,
        missing = missing
      ) %>%
      bold_labels() %>%
      modify_header(label = "**Characteristic**")
  }

  ft <- tbl %>% as_flex_table()
  suffix <- if (group) "_grouped" else "_overall"
  docx_path <- file.path(output_dir, paste0(file_name, suffix, ".docx"))
  dir.create(output_dir, showWarnings = FALSE, recursive = TRUE)
  save_as_docx(ft, path = docx_path)
  message("Table saved: ", docx_path)
  return(ft)
}


baseline_summary_list <- function(data, vars, group_by = NULL) {
  data <- as.data.frame(data)
  all_vars <- intersect(vars, names(data))
  summaries <- list()
  for (v in all_vars) {
    col_data <- suppressWarnings(as.numeric(as.character(data[[v]])))
    n_miss <- sum(is.na(col_data))
    valid_data <- na.omit(col_data)
    n_valid <- length(valid_data)
    n_unique <- length(unique(valid_data))
    if (n_unique > 10) {
      q25 <- quantile(valid_data, 0.25); q75 <- quantile(valid_data, 0.75)
      entry <- list(
        variable=v, type="continuous", n=n_valid, missing=n_miss,
        mean=round(mean(valid_data),2), sd=round(sd(valid_data),2),
        median=round(median(valid_data),2), q25=round(q25,2), q75=round(q75,2),
        min=round(min(valid_data),2), max=round(max(valid_data),2),
        display="median [IQR]"
      )
    } else {
      t <- table(as.character(col_data), useNA="no")
      entry <- list(
        variable=v, type="categorical", n=n_valid, missing=n_miss,
        levels=as.list(t), levels_pct=as.list(round(prop.table(t)*100,1))
      )
    }
    summaries[[v]] <- entry
  }
  summaries
}